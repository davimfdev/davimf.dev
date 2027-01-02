/** Operações do suporte. A permissão é conferida no roteador; toda mudança grava quem fez e, quando manual, o motivo. */

import type { SqlRow } from '../db';
import { disabledModulesOf } from '../dashboard/modules';
import { ConflictError, NotFoundError, ValidationError } from '../payments/domain/errors';
import { isoDate, num, paymentsSql, str } from '../payments/infrastructure/db';
import { billingBotSql, billingTx } from './db';
import { syncGuild, syncPending } from './entitlements';
import { itemsOf } from './contracts';
import { periodPrice, quoteOf, withDependents, withRequirements, type Interval } from './pricing';
import { LIVE, loadCatalog, loadSettings, lockContract, logEvent, requireContract, withModules, type Contract } from './store';

const DAY = 86_400_000;

/** Receita recorrente mensal do contrato, já com o desconto vigente. Teste grátis e atraso suspenso não contam. */
export function monthlyRevenue(contract: Contract): number {
  if (contract.status !== 'ACTIVE' && contract.status !== 'PAST_DUE') return 0;
  const { totalCents } = quoteOf(contract.modules.filter((item) => !item.removeAt), contract.promoPercent);
  return Math.round(contract.interval === 'year' ? totalCents / 12 : totalCents);
}

export async function overview() {
  // shortcut: lê todos os contratos de uma vez; paginar a lista e somar no banco se passarem de alguns milhares.
  const contracts = await withModules(await paymentsSql`SELECT * FROM bot_contracts ORDER BY created_at DESC`);
  const [catalog, settings, promotions, [received], rejected] = await Promise.all([
    loadCatalog(), loadSettings(),
    paymentsSql`SELECT p.*, (SELECT count(*)::int FROM bot_contracts c WHERE c.promo_code = p.code AND c.period_end IS NOT NULL) AS uses
                  FROM bot_plan_promotions p ORDER BY created_at DESC`,
    paymentsSql`SELECT coalesce(sum(p.amount_cents - p.refunded_cents), 0) AS cents FROM payments p
                  JOIN bot_contract_charges c ON c.order_id = p.order_id
                 WHERE p.paid_at > now() - interval '30 days' AND p.status IN ('PAID','PARTIALLY_REFUNDED')`,
    paymentsSql`SELECT DISTINCT contract_id FROM bot_contract_events
                 WHERE kind IN ('auto-charge-mismatch','upgrade-paid-twice') AND created_at > now() - interval '30 days'`,
  ]);
  const late = contracts.filter((contract) => contract.status === 'PAST_DUE');
  const attention = new Set(rejected.map((row) => str(row.contract_id)));
  return {
    totals: {
      clients: new Set(contracts.filter((contract) => LIVE.includes(contract.status)).map((contract) => contract.userId)).size,
      mrrCents: contracts.reduce((sum, contract) => sum + monthlyRevenue(contract), 0),
      overdueCents: late.reduce((sum, contract) =>
        sum + quoteOf(contract.modules.filter((item) => !item.removeAt), contract.promoPercent).totalCents, 0),
      receivedCents: num(received.cents),
      byStatus: Object.fromEntries(['TRIAL', 'ACTIVE', 'PAST_DUE', 'SUSPENDED', 'PENDING', 'CANCELLED']
        .map((status) => [status, contracts.filter((contract) => contract.status === status).length])),
    },
    contracts: contracts.map((contract) => ({ ...contract, mrrCents: monthlyRevenue(contract), attention: attention.has(contract.id) })),
    catalog, settings,
    promotions: promotions.map((row) => ({
      code: str(row.code), percent: num(row.percent), cycles: row.cycles === null ? null : num(row.cycles),
      maxUses: row.max_uses === null ? null : num(row.max_uses), expiresAt: isoDate(row.expires_at),
      active: row.active === true, uses: num(row.uses),
    })),
    legacy: await legacyGuilds(),
  };
}

/** Clientes anteriores às assinaturas: servidores atendidos sem contrato. Continuam como estão até serem vinculados. */
async function legacyGuilds() {
  const rows = await billingBotSql`
    SELECT g.guild_id, g.guild_name, g.owner_id, b.bot_user_id, i.client_name, c.disabled_modules
      FROM bot_guilds g JOIN bot_instances i ON i.id = g.bot_instance_id
      LEFT JOIN hosted_bots b ON b.id = g.bot_instance_id
      LEFT JOIN guild_config c ON c.guild_id = g.guild_id
     WHERE g.bot_present AND c.subscription_status IS NULL AND NOT coalesce(b.billing_managed, false)
     ORDER BY i.client_name, g.guild_name`;
  return rows.map((row) => ({
    guildId: str(row.guild_id), guildName: str(row.guild_name), ownerId: row.owner_id ? str(row.owner_id) : null,
    clientName: str(row.client_name), hosted: Boolean(row.bot_user_id), botUserId: row.bot_user_id ? str(row.bot_user_id) : null,
    disabledModules: disabledModulesOf(row.disabled_modules),
  }));
}

export async function contractHistory(contractId: string) {
  await requireContract(contractId);
  const [events, charges] = await Promise.all([
    paymentsSql`SELECT actor, kind, reason, data, created_at FROM bot_contract_events WHERE contract_id = ${contractId} ORDER BY id DESC LIMIT 200`,
    listCharges([contractId]),
  ]);
  return {
    events: events.map((row) => ({ actor: str(row.actor), kind: str(row.kind), reason: row.reason, data: row.data, createdAt: isoDate(row.created_at) })),
    charges,
  };
}

/** Histórico financeiro: só pedidos que chegaram a ter pagamento. */
export async function listCharges(contractIds: string[]) {
  const rows = await paymentsSql`
    SELECT c.contract_id, c.kind, c.items, c.discount_cents, c.auto, c.period_start, c.period_end, c.created_at,
           o.id AS order_id, o.reference, o.amount_cents, o.status, o.paid_at, p.method
      FROM bot_contract_charges c JOIN orders o ON o.id = c.order_id
      JOIN LATERAL (SELECT method FROM payments WHERE order_id = o.id ORDER BY created_at DESC LIMIT 1) p ON true
     WHERE c.contract_id = ANY(${contractIds}::uuid[]) ORDER BY c.created_at DESC LIMIT 200`;
  return rows.map((row: SqlRow) => ({
    contractId: str(row.contract_id), orderId: str(row.order_id), reference: str(row.reference), kind: str(row.kind),
    modules: itemsOf(row.items).map((item) => item.module), amountCents: num(row.amount_cents), discountCents: num(row.discount_cents),
    auto: row.auto === true, status: str(row.status), method: str(row.method), paidAt: isoDate(row.paid_at),
    periodStart: isoDate(row.period_start), periodEnd: isoDate(row.period_end), createdAt: isoDate(row.created_at),
  }));
}

// -------------------------------------------------- liberação manual -------

export async function grantModule(contractId: string, actor: string, module: string, reason: string): Promise<void> {
  const guildId = await billingTx(async (tx) => {
    const contract = await lockContract(tx, contractId);
    const catalog = await loadCatalog(tx);
    if (!catalog.some((item) => item.code === module)) throw new NotFoundError('Módulo não encontrado.', 'MODULE_NOT_FOUND');
    if (contract.granted.includes(module)) throw new ConflictError('Este módulo já está liberado.', 'ALREADY_GRANTED');
    // O que o módulo exige vem junto, a menos que o cliente já pague por isso ou já esteja liberado.
    const owned = contract.modules.filter((item) => !item.removeAt).map((item) => item.module);
    const missing = withRequirements([module], catalog)
      .filter((code) => code === module || (!owned.includes(code) && !contract.granted.includes(code)));
    for (const code of missing) {
      await tx`INSERT INTO bot_contract_grants (contract_id, module, reason, granted_by) VALUES (${contractId}, ${code}, ${reason}, ${actor})`;
    }
    await tx`UPDATE bot_contracts SET sync_pending = (guild_id IS NOT NULL), updated_at = now() WHERE id = ${contractId}`;
    await logEvent(tx, contractId, actor, 'module-granted', { modules: missing }, reason);
    return contract.guildId;
  });
  if (guildId) await syncPending(guildId);
}

export async function revokeGrant(contractId: string, actor: string, module: string, reason: string): Promise<void> {
  const guildId = await billingTx(async (tx) => {
    const contract = await lockContract(tx, contractId);
    if (!contract.granted.includes(module)) throw new ConflictError('Este módulo não está liberado manualmente.', 'NOT_GRANTED');
    const owned = contract.modules.map((item) => item.module);
    const leaving = owned.includes(module) ? [module] : withDependents(module, contract.granted, await loadCatalog(tx));
    await tx`UPDATE bot_contract_grants SET revoked_at = now(), revoked_by = ${actor}
              WHERE contract_id = ${contractId} AND module = ANY(${leaving}::text[]) AND revoked_at IS NULL`;
    await tx`UPDATE bot_contracts SET sync_pending = (guild_id IS NOT NULL), updated_at = now() WHERE id = ${contractId}`;
    await logEvent(tx, contractId, actor, 'grant-revoked', { modules: leaving }, reason);
    return contract.guildId;
  });
  if (guildId) await syncPending(guildId);
}

// ------------------------------------------- migração de quem já é cliente --

export type Adoption = {
  guildId: string; userId: string; email: string; interval: Interval; dueAt: string; reason: string;
  /** Preço por período já combinado com o cliente. Módulo fora daqui usa o do catálogo. */
  prices: Record<string, number>;
};

/** Cria o contrato de um servidor que já é atendido, com os módulos que estão ligados nele. Não cobra nada. */
export async function adoptGuild(actor: string, input: Adoption): Promise<string> {
  const due = Date.parse(input.dueAt);
  if (!Number.isFinite(due) || due <= Date.now() || due > Date.now() + 730 * DAY) {
    throw new ValidationError('O vencimento precisa ser uma data futura.', 'INVALID_DUE_DATE');
  }
  const guild = (await legacyGuilds()).find((item) => item.guildId === input.guildId);
  if (!guild) throw new NotFoundError('Servidor sem contrato não encontrado.', 'GUILD_NOT_FOUND');

  const [catalog, settings] = await Promise.all([loadCatalog(), loadSettings()]);
  const on = withRequirements(catalog.map((item) => item.code).filter((code) => !guild.disabledModules.includes(code)), catalog);
  const id = await billingTx(async (tx) => {
    const [row] = await tx`
      INSERT INTO bot_contracts (user_id, user_email, status, billing_interval, period_start, period_end, bot_user_id, guild_id, guild_name, sync_pending)
      VALUES (${input.userId}, ${input.email}, 'ACTIVE', ${input.interval}, now(), ${new Date(due).toISOString()}::timestamptz,
              ${guild.botUserId}, ${guild.guildId}, ${guild.guildName}, true)
      ON CONFLICT DO NOTHING RETURNING id`;
    if (!row) throw new ConflictError('Este servidor já tem uma assinatura.', 'GUILD_TAKEN');
    const items = catalog.filter((item) => on.includes(item.code)).map((item) => ({
      module: item.code, priceCents: input.prices[item.code] ?? periodPrice(item, input.interval, settings.annualMonthsCharged),
    }));
    for (const item of items) {
      await tx`INSERT INTO bot_contract_modules (contract_id, module, price_cents) VALUES (${str(row.id)}, ${item.module}, ${item.priceCents})`;
    }
    await logEvent(tx, str(row.id), actor, 'adopted', { guildId: guild.guildId, items, dueAt: input.dueAt }, input.reason);
    return str(row.id);
  });
  await syncPending(input.guildId);
  return id;
}

/** Põe um servidor já atendido numa assinatura que está sem servidor. Os módulos dele passam a seguir a assinatura. */
export async function linkLegacyGuild(contractId: string, actor: string, guildId: string, reason: string): Promise<void> {
  const guild = (await legacyGuilds()).find((item) => item.guildId === guildId);
  if (!guild) throw new NotFoundError('Servidor sem contrato não encontrado.', 'GUILD_NOT_FOUND');
  await billingTx(async (tx) => {
    const contract = await lockContract(tx, contractId);
    if (!LIVE.includes(contract.status)) throw new ConflictError('Esta assinatura não está em dia.', 'CONTRACT_NOT_ACTIVE');
    if (contract.guildId) throw new ConflictError('Esta assinatura já tem servidor.', 'GUILD_ALREADY_LINKED');
    if (contract.botUserId && contract.botUserId !== guild.botUserId) throw new ConflictError('Esta assinatura já tem outro bot.', 'BOT_ALREADY_SET');
    const taken = await tx`SELECT 1 FROM bot_contracts WHERE guild_id = ${guildId} AND status <> 'CANCELLED'`;
    if (taken[0]) throw new ConflictError('Este servidor já tem uma assinatura.', 'GUILD_TAKEN');
    await tx`UPDATE bot_contracts SET guild_id = ${guildId}, guild_name = ${guild.guildName}, bot_user_id = ${guild.botUserId},
                    sync_pending = true, updated_at = now() WHERE id = ${contractId}`;
    await logEvent(tx, contractId, actor, 'server-linked', { guildId, botUserId: guild.botUserId }, reason);
  });
  await syncPending(guildId);
}

/** Solta o servidor do contrato: ele volta ao controle manual e o contrato fica livre para outro servidor. */
export async function unlinkServer(contractId: string, actor: string, reason: string): Promise<void> {
  const { guildId, botUserId } = await billingTx(async (tx) => {
    const contract = await lockContract(tx, contractId);
    if (!contract.guildId) throw new ConflictError('Esta assinatura não tem servidor.', 'GUILD_NOT_LINKED');
    await tx`UPDATE bot_contracts SET guild_id = NULL, guild_name = NULL, bot_user_id = NULL, sync_pending = false, updated_at = now() WHERE id = ${contractId}`;
    await logEvent(tx, contractId, actor, 'server-unlinked', { guildId: contract.guildId, botUserId: contract.botUserId }, reason);
    return contract;
  });
  // Sem isto a rotina voltaria a bloquear o servidor, por ele ficar sem contrato.
  await billingBotSql`UPDATE hosted_bots SET billing_managed = false, billing_suspended = false WHERE bot_user_id = ${botUserId}`;
  await syncGuild(str(guildId));
}

// -------------------------------------------------------------- catálogo ---

export type ModuleInput = {
  code: string; label: string; description: string; monthlyPriceCents: number; requires: string[]; active: boolean; sort: number;
};

/** Cria ou altera. Contratos existentes mantêm o preço que já tinham. */
export async function saveModule(actor: string, input: ModuleInput): Promise<void> {
  if (!/^[A-Z][A-Za-z0-9]{1,39}$/.test(input.code)) throw new ValidationError('O código é o nome do módulo no bot, como "Tickets".', 'INVALID_CODE');
  if (input.monthlyPriceCents < 0 || input.monthlyPriceCents > 10_000_000) throw new ValidationError('Preço inválido.', 'INVALID_PRICE');
  await billingTx(async (tx) => {
    const catalog = await loadCatalog(tx);
    const before = catalog.find((item) => item.code === input.code);
    if (before?.required && !input.active) throw new ConflictError('A Base faz parte de toda assinatura.', 'MODULE_REQUIRED');
    if (input.requires.some((code) => code === input.code || !catalog.some((item) => item.code === code))) {
      throw new ValidationError('Uma das dependências não existe no catálogo.', 'INVALID_REQUIREMENT');
    }
    if (input.requires.some((code) => withRequirements([code], catalog).includes(input.code))) {
      throw new ValidationError('Dois módulos não podem depender um do outro.', 'CIRCULAR_REQUIREMENT');
    }
    await tx`
      INSERT INTO bot_plan_modules (code, label, description, monthly_price_cents, requires, active, sort)
      VALUES (${input.code}, ${input.label}, ${input.description}, ${input.monthlyPriceCents}, ${input.requires}::text[], ${input.active}, ${input.sort})
      ON CONFLICT (code) DO UPDATE SET label = EXCLUDED.label, description = EXCLUDED.description,
        monthly_price_cents = EXCLUDED.monthly_price_cents, requires = EXCLUDED.requires, active = EXCLUDED.active,
        sort = EXCLUDED.sort, updated_at = now()`;
    // Módulo novo no catálogo começa desligado em todo servidor com contrato.
    if (!before) await tx`UPDATE bot_contracts SET sync_pending = true WHERE guild_id IS NOT NULL`;
    await logEvent(tx, null, actor, 'catalog-saved', { before: before ?? null, after: input });
  });
}

export type SettingsInput = Awaited<ReturnType<typeof loadSettings>>;

export async function saveSettings(actor: string, input: SettingsInput): Promise<void> {
  const within = (value: number, min: number, max: number) => value >= min && value <= max;
  if (!within(input.annualMonthsCharged, 1, 12) || !within(input.trialDays, 0, 90) || !within(input.graceDays, 0, 60) || !within(input.reminderDays, 1, 30)) {
    throw new ValidationError('Uma das regras está fora do limite.', 'INVALID_SETTINGS');
  }
  const before = await loadSettings();
  await paymentsSql`
    UPDATE bot_plan_settings SET monthly_enabled = ${input.monthlyEnabled}, annual_enabled = ${input.annualEnabled},
           annual_months_charged = ${input.annualMonthsCharged}, trial_days = ${input.trialDays},
           grace_days = ${input.graceDays}, reminder_days = ${input.reminderDays}, updated_at = now()`;
  await logEvent(paymentsSql, null, actor, 'settings-saved', { before, after: input });
}

export type PromotionInput = {
  code: string; percent: number; cycles: number | null; maxUses: number | null; expiresAt: string | null; active: boolean;
};

/** Mudar ou desligar uma promoção não altera o desconto de quem já a usou. */
export async function savePromotion(actor: string, input: PromotionInput): Promise<void> {
  const code = input.code.trim().toUpperCase();
  if (!/^[A-Z0-9_-]{3,30}$/.test(code)) throw new ValidationError('Use de 3 a 30 letras, números, - ou _ no cupom.', 'INVALID_CODE');
  if (input.percent < 1 || input.percent > 90 || (input.cycles !== null && (input.cycles < 1 || input.cycles > 60)) || (input.maxUses !== null && input.maxUses < 1)
    || (input.expiresAt !== null && !Number.isFinite(Date.parse(input.expiresAt)))) {
    throw new ValidationError('Os valores do cupom estão fora do limite.', 'INVALID_PROMOTION');
  }
  await paymentsSql`
    INSERT INTO bot_plan_promotions (code, percent, cycles, max_uses, expires_at, active)
    VALUES (${code}, ${input.percent}, ${input.cycles}, ${input.maxUses}, ${input.expiresAt}::timestamptz, ${input.active})
    ON CONFLICT (code) DO UPDATE SET percent = EXCLUDED.percent, cycles = EXCLUDED.cycles, max_uses = EXCLUDED.max_uses,
      expires_at = EXCLUDED.expires_at, active = EXCLUDED.active`;
  await logEvent(paymentsSql, null, actor, 'promotion-saved', { ...input, code });
}
