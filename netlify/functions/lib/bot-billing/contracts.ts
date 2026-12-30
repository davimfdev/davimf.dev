/**
 * Contratos da hospedagem de bots.
 *
 * O preço de tudo sai do catálogo e do contrato, nunca da requisição. Um pagamento só muda o contrato por
 * `applyCharge`, chamado quando o provedor confirma, e `applied_at` garante que ele valha uma vez só.
 */

import { randomUUID } from 'node:crypto';
import type { SqlClient } from '../db';
import { ConflictError, ValidationError } from '../payments/domain/errors';
import type { Order, VerifiedLegalAcceptance } from '../payments/domain/types';
import { json, num, optionalNum, optionalStr, paymentsSql, str } from '../payments/infrastructure/db';
import { createOrder, findOrderById } from '../payments/repositories/OrderRepository';
import { findProductByCode } from '../payments/repositories/ProductRepository';
import { billingTx } from './db';
import { syncPending } from './entitlements';
import {
  MIN_CHARGE_CENTS, periodPrice, prorated, quoteOf, withDependents, withRequirements,
  type Interval, type Item, type PlanModule, type Quote,
} from './pricing';
import {
  LIVE, loadCatalog, loadSettings, lockContract, logEvent, requireContract, type Contract, type PlanSettings,
} from './store';

export const PRODUCT_CODE = 'bot-subscription';
/** Antes disso não há o que renovar; evita pagar vários períodos por engano. */
export const RENEW_WINDOW_DAYS = 15;
const DAY = 86_400_000;
const MAX_PENDING = 5;

const months = (interval: Interval) => (interval === 'year' ? 12 : 1);

// ------------------------------------------------------------- orçamento ---

function requireOnSale(codes: string[], catalog: PlanModule[]): void {
  for (const code of codes) {
    if (!catalog.some((module) => module.code === code && module.active)) {
      throw new ValidationError(`O módulo "${code}" não está à venda.`, 'MODULE_UNAVAILABLE');
    }
  }
}

function requireInterval(value: unknown, settings: PlanSettings): Interval {
  if ((value === 'month' && settings.monthlyEnabled) || (value === 'year' && settings.annualEnabled)) return value;
  throw new ValidationError('Este plano não está disponível.', 'INTERVAL_UNAVAILABLE');
}

/** Itens com o preço ATUAL do catálogo. */
function priced(codes: string[], catalog: PlanModule[], interval: Interval, settings: PlanSettings): Item[] {
  const wanted = withRequirements(codes, catalog);
  requireOnSale([...codes, ...wanted], catalog);
  return catalog.filter((module) => wanted.includes(module.code))
    .map((module) => ({ module: module.code, priceCents: periodPrice(module, interval, settings.annualMonthsCharged) }));
}

type Promotion = { code: string; percent: number; cycles: number | null };

/** `userId` ausente = simulação pública, sem saber quem compra. */
async function requirePromotion(sql: SqlClient, rawCode: string, userId?: string): Promise<Promotion> {
  const code = rawCode.trim().toUpperCase();
  const [row] = await sql`
    SELECT code, percent, cycles, max_uses,
           (SELECT count(*)::int FROM bot_contracts c WHERE c.promo_code = p.code AND c.period_end IS NOT NULL) AS uses,
           EXISTS (SELECT 1 FROM bot_contracts c WHERE c.promo_code = p.code AND c.period_end IS NOT NULL
                      AND c.user_id = ${userId ?? null}::text) AS used
      FROM bot_plan_promotions p
     WHERE code = ${code} AND active AND (expires_at IS NULL OR expires_at > now())`;
  // shortcut: dois pagamentos simultâneos podem passar 1 do limite de usos; travar a promoção se isso importar.
  if (!row || (row.max_uses !== null && num(row.uses) >= num(row.max_uses))) {
    throw new ValidationError('Este cupom não existe ou já expirou.', 'PROMO_INVALID');
  }
  if (row.used === true) throw new ConflictError('Você já usou este cupom.', 'PROMO_ALREADY_USED');
  return { code, percent: num(row.percent), cycles: optionalNum(row.cycles) };
}

export async function publicCatalog() {
  const [catalog, settings] = await Promise.all([loadCatalog(), loadSettings()]);
  return {
    modules: catalog.filter((module) => module.active).map((module) => ({
      code: module.code, label: module.label, description: module.description,
      monthlyPriceCents: module.monthlyPriceCents, required: module.required,
      // Já resolvido: a tela só marca e desmarca, sem conhecer regra nenhuma.
      requires: withRequirements([module.code], catalog).filter((code) => code !== module.code),
    })),
    intervals: [...(settings.monthlyEnabled ? ['month'] : []), ...(settings.annualEnabled ? ['year'] : [])],
    annualMonthsCharged: settings.annualMonthsCharged,
    trialDays: settings.trialDays,
    graceDays: settings.graceDays,
  };
}

export async function publicQuote(input: { modules: string[]; interval: unknown; promo?: string }) {
  const [catalog, settings] = await Promise.all([loadCatalog(), loadSettings()]);
  const interval = requireInterval(input.interval, settings);
  const promo = input.promo ? await requirePromotion(paymentsSql, input.promo) : null;
  return {
    ...quoteOf(priced(input.modules, catalog, interval, settings), promo?.percent ?? null),
    interval, promo,
  };
}

/** O próximo período: preço gravado no contrato. Contrato cancelado que volta paga o preço do dia. */
export async function periodQuote(contract: Contract): Promise<Quote> {
  const keep = contract.modules.filter((item) => !item.removeAt);
  if (contract.status !== 'CANCELLED') {
    return quoteOf(keep.map(({ module, priceCents }) => ({ module, priceCents })), contract.promoPercent);
  }
  const [catalog, settings] = await Promise.all([loadCatalog(), loadSettings()]);
  const onSale = keep.map((item) => item.module).filter((code) => catalog.some((m) => m.code === code && m.active));
  return quoteOf(priced(onSale, catalog, requireInterval(contract.interval, settings), settings), null);
}

/** Módulos novos no meio do período: paga só o que falta até o vencimento. `Quote.items` traz o preço cheio. */
export async function upgradeQuote(contract: Contract, modules: string[]): Promise<Quote> {
  if (contract.status !== 'ACTIVE' || !contract.periodEnd) {
    throw new ConflictError('Regularize a assinatura antes de adicionar módulos.', 'CONTRACT_NOT_ACTIVE');
  }
  const items = await newItems(contract, modules);
  const [span] = await paymentsSql`
    SELECT extract(epoch FROM ${contract.periodEnd}::timestamptz - now()) * 1000 AS remaining,
           extract(epoch FROM ${contract.periodEnd}::timestamptz
             - (${contract.periodEnd}::timestamptz - make_interval(months => ${months(contract.interval)}::int))) * 1000 AS period`;
  const totalCents = items.reduce((sum, item) => sum + prorated(item.priceCents, num(span.remaining), num(span.period)), 0);
  return { items, subtotalCents: totalCents, discountCents: 0, totalCents };
}

async function newItems(contract: Contract, modules: string[], sql: SqlClient = paymentsSql): Promise<Item[]> {
  const [catalog, settings] = [await loadCatalog(sql), await loadSettings(sql)];
  const owned = new Map(contract.modules.map((item) => [item.module, item]));
  if (modules.length === 0) throw new ValidationError('Escolha ao menos um módulo.', 'MODULE_REQUIRED');
  if (modules.some((code) => owned.has(code))) throw new ConflictError('Este módulo já está na assinatura.', 'MODULE_ALREADY_ACTIVE');
  const scheduled = withRequirements(modules, catalog).find((code) => owned.get(code)?.removeAt);
  if (scheduled) {
    throw new ConflictError('Desfaça a remoção do módulo de que este depende antes de adicioná-lo.', 'REQUIREMENT_LEAVING');
  }
  const missing = withRequirements(modules, catalog).filter((code) => !owned.has(code));
  requireOnSale([...modules, ...missing], catalog);
  return catalog.filter((module) => missing.includes(module.code))
    .map((module) => ({ module: module.code, priceCents: periodPrice(module, contract.interval, settings.annualMonthsCharged) }));
}

// --------------------------------------------------------------- criação ---

export type NewContract = {
  userId: string; email: string; modules: string[]; interval: unknown; promo?: string; trial: boolean;
};

export async function createContract(input: NewContract): Promise<Contract> {
  const id = await billingTx(async (tx) => {
    // Uma criação por vez por pessoa: sem isto, dois cliques dariam dois testes grátis.
    await tx`SELECT pg_advisory_xact_lock(hashtext(${`bot-contract:${input.userId}`}))`;
    const [catalog, settings] = [await loadCatalog(tx), await loadSettings(tx)];
    const interval = requireInterval(input.interval, settings);
    const items = priced(input.modules, catalog, interval, settings);
    const promo = input.promo ? await requirePromotion(tx, input.promo, input.userId) : null;

    if (input.trial) {
      if (settings.trialDays === 0) throw new ConflictError('O teste grátis não está disponível.', 'TRIAL_DISABLED');
      const used = await tx`SELECT 1 FROM bot_contracts WHERE user_id = ${input.userId} AND period_end IS NOT NULL LIMIT 1`;
      if (used[0]) throw new ConflictError('O teste grátis vale só para a primeira assinatura.', 'TRIAL_USED');
    } else {
      const [open] = await tx`SELECT count(*)::int AS n FROM bot_contracts WHERE user_id = ${input.userId} AND status = 'PENDING'`;
      if (num(open.n) >= MAX_PENDING) {
        throw new ConflictError('Você já tem assinaturas aguardando pagamento. Pague ou cancele uma delas.', 'TOO_MANY_PENDING');
      }
    }

    const [row] = await tx`
      INSERT INTO bot_contracts (user_id, user_email, status, billing_interval, period_start, period_end, trial_used,
                                 promo_code, promo_percent, promo_cycles_left)
      VALUES (${input.userId}, ${input.email}, ${input.trial ? 'TRIAL' : 'PENDING'}, ${interval},
              CASE WHEN ${input.trial}::boolean THEN now() END,
              CASE WHEN ${input.trial}::boolean THEN now() + make_interval(days => ${settings.trialDays}::int) END,
              ${input.trial}, ${promo?.code ?? null}, ${promo?.percent ?? null}, ${promo?.cycles ?? null})
      RETURNING id`;
    const contractId = str(row.id);
    for (const item of items) await putModule(tx, contractId, item);
    await logEvent(tx, contractId, input.userId, input.trial ? 'trial-started' : 'created', { items, interval, promo: promo?.code });
    return contractId;
  });
  return requireContract(id);
}

const putModule = (tx: SqlClient, contractId: string, item: Item) => tx`
  INSERT INTO bot_contract_modules (contract_id, module, price_cents) VALUES (${contractId}, ${item.module}, ${item.priceCents})
  ON CONFLICT (contract_id, module) DO UPDATE SET price_cents = EXCLUDED.price_cents, remove_at = NULL`;

// -------------------------------------------------------------- checkout ---

export type CheckoutInput = {
  kind: 'period' | 'upgrade';
  /** Só para `upgrade`. */
  modules: string[];
  legalAcceptance: VerifiedLegalAcceptance;
};

/** O que falta pagar agora, já conferido. Lança quando não há o que pagar neste momento. */
export async function checkoutQuote(contract: Contract, kind: 'period' | 'upgrade', modules: string[]): Promise<Quote> {
  if (kind === 'upgrade') return upgradeQuote(contract, modules);
  if (!renewable(contract)) {
    throw new ConflictError(
      contract.providerSubscriptionId
        ? 'A renovação automática já vai cobrar este período.'
        : `A renovação abre ${RENEW_WINDOW_DAYS} dias antes do vencimento.`,
      'NOT_RENEWABLE_YET',
    );
  }
  if (contract.status === 'PENDING' && contract.promoCode) await requirePromotion(paymentsSql, contract.promoCode, contract.userId);
  if (contract.status === 'CANCELLED' && contract.guildId) {
    const taken = await paymentsSql`SELECT 1 FROM bot_contracts WHERE guild_id = ${contract.guildId} AND status <> 'CANCELLED'`;
    if (taken[0]) throw new ConflictError('Este servidor já tem outra assinatura.', 'GUILD_TAKEN');
  }
  return periodQuote(contract);
}

export function renewable(contract: Contract): boolean {
  if (contract.status !== 'ACTIVE' && contract.status !== 'TRIAL') return true;
  if (contract.providerSubscriptionId) return false;
  return contract.status === 'TRIAL' || Date.parse(contract.periodEnd ?? '') - Date.now() <= RENEW_WINDOW_DAYS * DAY;
}

/** `order: null` = não havia o que cobrar e o módulo já foi adicionado. */
export async function checkout(contractId: string, userId: string, input: CheckoutInput): Promise<{ order: Order | null; quote: Quote }> {
  const contract = await requireContract(contractId, userId);
  const quote = await checkoutQuote(contract, input.kind, input.modules);

  if (quote.totalCents < MIN_CHARGE_CENTS) {
    if (input.kind === 'period') throw new ConflictError('O valor deste plano é baixo demais para cobrar. Fale com o suporte.', 'AMOUNT_TOO_LOW');
    await billingTx(async (tx) => {
      const locked = await lockContract(tx, contractId, userId);
      if (locked.status !== 'ACTIVE') throw new ConflictError('Regularize a assinatura antes de adicionar módulos.', 'CONTRACT_NOT_ACTIVE');
      for (const item of quote.items) await putModule(tx, contractId, item);
      await touch(tx, contractId);
      await logEvent(tx, contractId, userId, 'modules-added', { items: quote.items, amountCents: 0 });
    });
    await syncPending(contract.guildId);
    return { order: null, quote };
  }

  // Fechar e abrir o checkout volta ao mesmo pedido, e não a um segundo Pix para a mesma coisa.
  const [open] = await paymentsSql`
    SELECT c.order_id FROM bot_contract_charges c JOIN orders o ON o.id = c.order_id
     WHERE c.contract_id = ${contractId} AND c.kind = ${input.kind} AND c.applied_at IS NULL AND c.reversed_at IS NULL
       AND o.status IN ('PENDING','PROCESSING') AND o.created_at > now() - interval '12 hours'
       AND c.items = ${quote.items}::jsonb AND (c.kind = 'upgrade' OR o.amount_cents = ${quote.totalCents})
     ORDER BY c.created_at DESC LIMIT 1`;
  if (open) return { order: await findOrderById(str(open.order_id)), quote };

  const order = await createCharge(contract, quote, {
    kind: input.kind, key: randomUUID(), auto: false, legalAcceptance: input.legalAcceptance,
  });
  return { order, quote };
}

/** Pedido + o que ele compra. Não muda o contrato. */
export async function createCharge(
  contract: Contract,
  quote: Quote,
  options: { kind: 'period' | 'upgrade'; key: string; auto: boolean; legalAcceptance?: VerifiedLegalAcceptance },
): Promise<Order> {
  const product = await findProductByCode(PRODUCT_CODE);
  if (!product?.active) throw new ConflictError('As assinaturas estão indisponíveis no momento.', 'PRODUCT_INACTIVE');
  const order = await createOrder({
    reference: `DVMF-${randomUUID().replace(/-/g, '').slice(0, 20).toUpperCase()}`,
    userId: contract.userId, userEmail: contract.userEmail, productId: product.id, productCode: product.code, quantity: 1,
    amountCents: quote.totalCents, currency: product.currency, autoRenew: false,
    idempotencyKey: `bot:${contract.id}:${options.key}`,
    metadata: { productName: product.name, contractId: contract.id }, legalAcceptance: options.legalAcceptance,
  });
  await paymentsSql`
    INSERT INTO bot_contract_charges (order_id, contract_id, kind, items, discount_cents, auto)
    VALUES (${order.id}, ${contract.id}, ${options.kind}, ${quote.items}::jsonb, ${quote.discountCents}, ${options.auto})
    ON CONFLICT (order_id) DO NOTHING`;
  return order;
}

/** Um pedido antigo não pode ser pago depois que o preço ou o contrato mudou. */
export async function assertChargePayable(orderId: string): Promise<void> {
  const [row] = await paymentsSql`
    SELECT c.kind, k.status FROM bot_contract_charges c JOIN bot_contracts k ON k.id = c.contract_id
     WHERE c.order_id = ${orderId} AND c.applied_at IS NULL AND c.created_at > now() - interval '24 hours'`;
  if (!row || (row.kind === 'upgrade' && row.status !== 'ACTIVE')) {
    throw new ConflictError('Este pedido venceu. Abra o pagamento de novo pela sua assinatura.', 'ORDER_STALE');
  }
}

// ------------------------------------------------- efeitos do pagamento ---

const touch = (tx: SqlClient, contractId: string) => tx`
  UPDATE bot_contracts SET sync_pending = (guild_id IS NOT NULL), updated_at = now() WHERE id = ${contractId}`;

export const itemsOf = (value: unknown): Item[] => {
  const list = typeof value === 'string' ? JSON.parse(value) as unknown : value;
  return Array.isArray(list) ? list.map((item) => ({ module: str(json(item).module), priceCents: num(json(item).priceCents) })) : [];
};

/** Desliga a renovação automática; o cancelamento no provedor fica na fila até dar certo. */
export const dropAutoRenew = (tx: SqlClient, contractId: string) => tx`
  UPDATE bot_contracts SET provider_cancel_ids = array_append(provider_cancel_ids, provider_subscription_id),
         provider_subscription_id = NULL, provider_amount_cents = NULL, updated_at = now()
   WHERE id = ${contractId} AND provider_subscription_id IS NOT NULL`;

/** Pagamento CONFIRMADO pelo provedor. Repetir não faz nada. */
export async function applyCharge(orderId: string): Promise<void> {
  const guildId = await billingTx(async (tx) => {
    const [charge] = await tx`
      UPDATE bot_contract_charges SET applied_at = now()
       WHERE order_id = ${orderId} AND applied_at IS NULL AND reversed_at IS NULL RETURNING *`;
    if (!charge) {
      const known = await tx`SELECT 1 FROM bot_contract_charges WHERE order_id = ${orderId}`;
      if (!known[0]) throw new Error(`pedido ${orderId} pago sem cobrança de contrato`);
      return null;
    }
    const contract = await lockContract(tx, str(charge.contract_id));
    const items = itemsOf(charge.items);
    if (charge.kind === 'upgrade') {
      for (const item of items) await putModule(tx, contract.id, item);
      const doubled = items.some((item) => contract.modules.some((owned) => owned.module === item.module && !owned.removeAt));
      await logEvent(tx, contract.id, 'system', doubled ? 'upgrade-paid-twice' : 'upgrade-paid', { orderId, items });
    } else {
      await applyPeriod(tx, contract, items, { orderId, auto: charge.auto === true, discounted: num(charge.discount_cents) > 0 });
    }
    await touch(tx, contract.id);
    return contract.guildId;
  });
  if (guildId) await syncPending(guildId);
}

async function applyPeriod(
  tx: SqlClient, contract: Contract, items: Item[], charge: { orderId: string; auto: boolean; discounted: boolean },
): Promise<void> {
  // Quem tem acesso soma ao fim do período; quem voltou começa agora.
  // shortcut: quem começa no dia 29-31 passa a vencer no dia 28 depois de fevereiro; guardar o dia original se reclamarem.
  const span = months(contract.interval);
  const [dates] = await tx`
    SELECT s.start, s.start + make_interval(months => ${span}::int) AS "end" FROM (
      SELECT CASE WHEN ${LIVE.includes(contract.status)}::boolean
                   AND ${contract.periodEnd}::timestamptz + make_interval(months => ${span}::int) > now()
                  THEN ${contract.periodEnd}::timestamptz ELSE now() END AS start) s`;
  const start = iso(dates.start);
  const end = iso(dates.end);

  const paid = items.map((item) => item.module);
  const running = LIVE.includes(contract.status) && Date.parse(start) > Date.now();
  for (const old of contract.modules.filter((item) => !paid.includes(item.module))) {
    // Não entrou nesta cobrança: vale até o fim do que já estava pago.
    if (running) {
      await tx`UPDATE bot_contract_modules SET remove_at = least(coalesce(remove_at, ${start}::timestamptz), ${start}::timestamptz)
                WHERE contract_id = ${contract.id} AND module = ${old.module}`;
    } else {
      await tx`DELETE FROM bot_contract_modules WHERE contract_id = ${contract.id} AND module = ${old.module}`;
    }
  }
  for (const item of items) await putModule(tx, contract.id, item);

  // Um cancelado que volta pode ter perdido o servidor para outro contrato: o pagamento vale e o cliente escolhe outro.
  const lostGuild = contract.status === 'CANCELLED' && contract.guildId !== null
    && Boolean((await tx`SELECT 1 FROM bot_contracts WHERE guild_id = ${contract.guildId} AND status <> 'CANCELLED'`)[0]);
  const cyclesLeft = charge.discounted && contract.promoCyclesLeft !== null ? contract.promoCyclesLeft - 1 : contract.promoCyclesLeft;
  await tx`
    UPDATE bot_contracts
       SET status = 'ACTIVE', period_start = ${start}::timestamptz, period_end = ${end}::timestamptz, cancel_at_period_end = false,
           promo_cycles_left = ${cyclesLeft},
           promo_percent = CASE WHEN ${cyclesLeft === 0 || contract.status === 'CANCELLED'}::boolean THEN NULL ELSE promo_percent END,
           guild_id = CASE WHEN ${lostGuild}::boolean THEN NULL ELSE guild_id END,
           guild_name = CASE WHEN ${lostGuild}::boolean THEN NULL ELSE guild_name END
     WHERE id = ${contract.id}`;
  await tx`UPDATE bot_contract_charges SET period_start = ${start}::timestamptz, period_end = ${end}::timestamptz
            WHERE order_id = ${charge.orderId}`;
  // Pagou por fora com a renovação automática ligada: ela cobraria de novo na data antiga.
  if (!charge.auto) await dropAutoRenew(tx, contract.id);
  await logEvent(tx, contract.id, 'system', 'period-paid', { orderId: charge.orderId, items, start, end, auto: charge.auto });
}

const iso = (value: unknown) => new Date(value as string | Date).toISOString();

/** Estorno integral ou contestação: desfaz o que o pedido comprou. Repetir não faz nada. */
export async function reverseCharge(orderId: string, cause: 'refund' | 'chargeback'): Promise<void> {
  const guildId = await billingTx(async (tx) => {
    const [charge] = await tx`
      UPDATE bot_contract_charges SET reversed_at = now() WHERE order_id = ${orderId} AND reversed_at IS NULL RETURNING *`;
    if (!charge?.applied_at) return null;
    const contract = await lockContract(tx, str(charge.contract_id));
    if (charge.kind === 'upgrade') await reverseUpgrade(tx, contract, charge);
    else await reversePeriod(tx, contract, charge, cause);
    await touch(tx, contract.id);
    await logEvent(tx, contract.id, 'system', cause, { orderId });
    return contract.guildId;
  });
  if (guildId) await syncPending(guildId);
}

async function reversePeriod(tx: SqlClient, contract: Contract, charge: Record<string, unknown>, cause: 'refund' | 'chargeback') {
  if (!LIVE.includes(contract.status)) return;
  const [row] = await tx`
    SELECT ${contract.periodEnd}::timestamptz - (${iso(charge.period_end)}::timestamptz - ${iso(charge.period_start)}::timestamptz) AS "end"`;
  const end = new Date(row.end as string | Date);
  if (end.getTime() > Date.now()) {
    await tx`UPDATE bot_contracts SET period_end = ${end.toISOString()}::timestamptz WHERE id = ${contract.id}`;
    return;
  }
  // Nada mais está pago. Contestação suspende (pode ser revertida); estorno encerra.
  await tx`UPDATE bot_contracts SET status = ${cause === 'refund' ? 'CANCELLED' : 'SUSPENDED'}, period_end = now() WHERE id = ${contract.id}`;
  await dropAutoRenew(tx, contract.id);
}

async function reverseUpgrade(tx: SqlClient, contract: Contract, charge: Record<string, unknown>) {
  // Um período pago depois já cobriu o módulo com outro dinheiro.
  const later = await tx`
    SELECT items FROM bot_contract_charges
     WHERE contract_id = ${contract.id} AND kind = 'period' AND reversed_at IS NULL AND applied_at > ${iso(charge.applied_at)}::timestamptz`;
  const covered = later.flatMap((row) => itemsOf(row.items)).map((item) => item.module);
  const catalog = await loadCatalog(tx);
  const owned = contract.modules.map((item) => item.module);
  const lost = itemsOf(charge.items).map((item) => item.module).filter((code) => !covered.includes(code))
    .flatMap((code) => withDependents(code, owned, catalog));
  await tx`DELETE FROM bot_contract_modules WHERE contract_id = ${contract.id} AND module = ANY(${lost}::text[])`;
}

// ----------------------------------------------------- pedidos do cliente ---

/** Adiciona sem cobrança: teste grátis (paga ao assinar) e contrato ainda não pago. */
export async function addUnpaidModules(contractId: string, userId: string, modules: string[]): Promise<void> {
  const guildId = await billingTx(async (tx) => {
    const contract = await lockContract(tx, contractId, userId);
    if (contract.status !== 'TRIAL' && contract.status !== 'PENDING') {
      throw new ConflictError('Este módulo precisa ser pago para entrar.', 'PAYMENT_REQUIRED');
    }
    const items = await newItems(contract, modules, tx);
    for (const item of items) await putModule(tx, contractId, item);
    await touch(tx, contractId);
    await logEvent(tx, contractId, userId, 'modules-added', { items });
    return contract.guildId;
  });
  if (guildId) await syncPending(guildId);
}

/** Com período pago, sai no vencimento e sem reembolso; sem período pago, sai na hora. */
export async function removeModule(contractId: string, userId: string, module: string): Promise<void> {
  const guildId = await billingTx(async (tx) => {
    const contract = await lockContract(tx, contractId, userId);
    const catalog = await loadCatalog(tx);
    if (!contract.modules.some((item) => item.module === module)) throw new ValidationError('Este módulo não está na assinatura.', 'MODULE_NOT_FOUND');
    if (catalog.find((item) => item.code === module)?.required) throw new ConflictError('Este módulo faz parte de toda assinatura.', 'MODULE_REQUIRED');
    const leaving = withDependents(module, contract.modules.map((item) => item.module), catalog);
    if (contract.status === 'ACTIVE') {
      await tx`UPDATE bot_contract_modules SET remove_at = ${contract.periodEnd}::timestamptz
                WHERE contract_id = ${contractId} AND module = ANY(${leaving}::text[]) AND remove_at IS NULL`;
    } else {
      await tx`DELETE FROM bot_contract_modules WHERE contract_id = ${contractId} AND module = ANY(${leaving}::text[])`;
    }
    await touch(tx, contractId);
    await logEvent(tx, contractId, userId, 'modules-removed', { modules: leaving, at: contract.status === 'ACTIVE' ? contract.periodEnd : 'now' });
    return contract.guildId;
  });
  if (guildId) await syncPending(guildId);
}

/** Desfaz a remoção agendada, junto com o que o módulo exige. */
export async function keepModule(contractId: string, userId: string, module: string): Promise<void> {
  await billingTx(async (tx) => {
    const contract = await lockContract(tx, contractId, userId);
    const wanted = withRequirements([module], await loadCatalog(tx));
    const leaving = contract.modules.filter((item) => wanted.includes(item.module) && item.removeAt);
    // Se já pagou um período sem o módulo, voltar com ele é uma compra nova.
    if (leaving.length === 0 || leaving.some((item) => item.removeAt !== contract.periodEnd)) {
      throw new ConflictError('Esta remoção não pode mais ser desfeita.', 'REMOVAL_FINAL');
    }
    await tx`UPDATE bot_contract_modules SET remove_at = NULL
              WHERE contract_id = ${contractId} AND module = ANY(${leaving.map((item) => item.module)}::text[])`;
    await touch(tx, contractId);
    await logEvent(tx, contractId, userId, 'modules-kept', { modules: leaving.map((item) => item.module) });
  });
}

/** Com acesso pago, vale até o vencimento. Sem, encerra na hora. */
export async function cancelContract(contractId: string, actor: string, options: { userId?: string; reason?: string; now?: boolean } = {}): Promise<Contract> {
  const guildId = await billingTx(async (tx) => {
    const contract = await lockContract(tx, contractId, options.userId);
    if (contract.status === 'CANCELLED') throw new ConflictError('Esta assinatura já foi cancelada.', 'ALREADY_CANCELLED');
    const later = !options.now && (contract.status === 'ACTIVE' || contract.status === 'TRIAL');
    await tx`UPDATE bot_contracts SET cancel_at_period_end = ${later}, status = ${later ? contract.status : 'CANCELLED'} WHERE id = ${contractId}`;
    await dropAutoRenew(tx, contractId);
    await touch(tx, contractId);
    await logEvent(tx, contractId, actor, later ? 'cancel-scheduled' : 'cancelled', {}, optionalStr(options.reason));
    return contract.guildId;
  });
  if (guildId) await syncPending(guildId);
  return requireContract(contractId);
}

export async function resumeContract(contractId: string, userId: string): Promise<void> {
  await billingTx(async (tx) => {
    const contract = await lockContract(tx, contractId, userId);
    if (!contract.cancelAtPeriodEnd || !LIVE.includes(contract.status)) {
      throw new ConflictError('Não há cancelamento agendado.', 'NOT_SCHEDULED');
    }
    await tx`UPDATE bot_contracts SET cancel_at_period_end = false, updated_at = now() WHERE id = ${contractId}`;
    await logEvent(tx, contractId, userId, 'cancel-undone');
  });
}
