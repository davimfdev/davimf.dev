/**
 * Rotas das assinaturas do bot (/api/bot-plans/*).
 *
 * Segue as regras de payments/http.ts: a identidade vem da sessão, nenhum valor em dinheiro vem do cliente (só o
 * suporte define preço, nas rotas de administração) e o pagamento em si continua em /api/payments/*.
 */

import { HostedBotError } from '../dashboard/hostedBots';
import { requireDashboardSession } from '../dashboard/session';
import { ForbiddenError, UnauthorizedError, ValidationError } from '../payments/domain/errors';
import {
  errorJson, headersOf, json, optionalInt, optionalString, originAllowed, parsePayer, readJson, rejectRawCardData,
  requireEmail, requireString, requireUser, toErrorResponse,
} from '../payments/http';
import { paymentsSql } from '../payments/infrastructure/db';
import { normalizePath, requireLegalAcceptance } from '../payments/router';
import {
  adoptGuild, contractHistory, grantModule, linkLegacyGuild, listCharges, overview, revokeGrant, saveModule, savePromotion, saveSettings, unlinkServer,
} from './admin';
import { disableAutoRenew, enableAutoRenew, flushProviderCancels } from './autoRenew';
import {
  addUnpaidModules, cancelContract, checkout, checkoutQuote, createContract, keepModule, periodQuote, PRODUCT_CODE, publicCatalog,
  publicQuote, removeModule, renewable, resumeContract,
} from './contracts';
import { botStates, linkServer, listServers, registerBot } from './provisioning';
import { loadCatalog, loadSettings, requireContract, withModules, type Contract } from './store';

type Body = Record<string, unknown>;
type User = Awaited<ReturnType<typeof requireUser>>;

const DAY = 86_400_000;

function requireCodes(body: Body, field = 'modules'): string[] {
  const value = body[field];
  if (!Array.isArray(value) || value.length > 50 || value.some((code) => typeof code !== 'string' || code.length > 40)) {
    throw new ValidationError(`Campo "${field}" inválido.`, 'FIELD_INVALID');
  }
  return value as string[];
}

function requireInt(body: Body, field: string): number {
  const value = optionalInt(body, field);
  if (value === undefined) throw new ValidationError(`Campo "${field}" é obrigatório.`, 'FIELD_REQUIRED');
  return value;
}

function requireReason(body: Body): string {
  const reason = requireString(body, 'reason', 300);
  if (reason.length < 3) throw new ValidationError('Explique o motivo.', 'REASON_REQUIRED');
  return reason;
}

const requireId = (body: Body) => requireString(body, 'contractId', 64);

async function sessionToken(request: Request): Promise<string> {
  const result = await requireDashboardSession({ headers: headersOf(request) });
  if (!result.ok) throw new UnauthorizedError('Faça login para continuar.', result.code);
  return result.session.accessToken;
}

async function describe(contracts: Contract[]) {
  const [settings, catalog, bots, charges] = await Promise.all([
    loadSettings(), loadCatalog(),
    botStates(contracts.flatMap((contract) => contract.botUserId ?? [])),
    listCharges(contracts.map((contract) => contract.id)),
  ]);
  const label = (code: string) => catalog.find((module) => module.code === code)?.label ?? code;
  return Promise.all(contracts.map(async (contract) => {
    const quote = await periodQuote(contract).catch(() => null); // plano ou módulo que saiu de venda
    return {
      id: contract.id, status: contract.status, interval: contract.interval, periodEnd: contract.periodEnd,
      cancelAtPeriodEnd: contract.cancelAtPeriodEnd, promoCode: contract.promoPercent ? contract.promoCode : null,
      promoPercent: contract.promoPercent, promoCyclesLeft: contract.promoCyclesLeft,
      modules: contract.modules.map((item) => ({
        code: item.module, label: label(item.module), priceCents: item.priceCents, removeAt: item.removeAt,
        required: catalog.find((module) => module.code === item.module)?.required ?? false,
        keepable: item.removeAt !== null && item.removeAt === contract.periodEnd,
      })),
      granted: contract.granted.map((code) => ({ code, label: label(code) })),
      nextAmountCents: quote?.totalCents ?? null,
      graceEndsAt: contract.status === 'PAST_DUE' && contract.periodEnd
        ? new Date(Date.parse(contract.periodEnd) + settings.graceDays * DAY).toISOString() : null,
      canPay: quote !== null && quote.totalCents > 0 && renewable(contract), autoRenew: contract.providerSubscriptionId !== null,
      guild: contract.guildId ? { id: contract.guildId, name: contract.guildName ?? contract.guildId } : null,
      bot: contract.botUserId ? { id: contract.botUserId, ...bots.get(contract.botUserId) } : null,
      charges: charges.filter((charge) => charge.contractId === contract.id)
        .map((charge) => ({ ...charge, modules: charge.modules.map(label) })),
      createdAt: contract.createdAt,
    };
  }));
}

const one = async (id: string, userId: string) => json({ contract: (await describe([await requireContract(id, userId)]))[0] });

type Handler = (context: { request: Request; user: User; body: Body; query: URLSearchParams }) => Promise<Response>;
type Route = { method: string; path: string; access: 'public' | 'user' | 'support'; handler: Handler };

const ROUTES: Route[] = [
  { method: 'GET', path: '/api/bot-plans/catalog', access: 'public', handler: async () => json(await publicCatalog()) },
  { method: 'POST', path: '/api/bot-plans/quote', access: 'public', handler: async ({ body }) =>
    json(await publicQuote({ modules: requireCodes(body), interval: body.interval, promo: optionalString(body, 'promo', 30) })) },

  { method: 'GET', path: '/api/bot-plans/contracts', access: 'user', handler: async ({ user }) => {
    const contracts = await withModules(await paymentsSql`SELECT * FROM bot_contracts WHERE user_id = ${user.id} ORDER BY created_at DESC`);
    // Desistências (nunca pagas nem testadas) não aparecem.
    return json({ contracts: await describe(contracts.filter((contract) => contract.status !== 'CANCELLED' || contract.periodEnd)) });
  } },
  { method: 'POST', path: '/api/bot-plans/contracts', access: 'user', handler: async ({ user, body }) => {
    const legal = requireLegalAcceptance(body);
    const contract = await createContract({
      userId: user.id, email: requireEmail(body), modules: requireCodes(body), interval: body.interval,
      promo: optionalString(body, 'promo', 30), trial: body.trial === true,
    });
    if (contract.status !== 'TRIAL') {
      const { order, quote } = await checkout(contract.id, user.id, { kind: 'period', modules: [], legalAcceptance: legal });
      return json({ contractId: contract.id, order: orderView(order), quote }, 201);
    }
    return json({ contractId: contract.id, order: null }, 201);
  } },
  { method: 'POST', path: '/api/bot-plans/contracts/quote', access: 'user', handler: async ({ user, body }) => {
    const contract = await requireContract(requireId(body), user.id);
    return json(await checkoutQuote(contract, 'upgrade', requireCodes(body)));
  } },
  { method: 'POST', path: '/api/bot-plans/contracts/checkout', access: 'user', handler: async ({ user, body }) => {
    const legalAcceptance = requireLegalAcceptance(body);
    const kind = body.kind === 'upgrade' ? 'upgrade' : 'period';
    const { order, quote } = await checkout(requireId(body), user.id, {
      kind, modules: kind === 'upgrade' ? requireCodes(body) : [], legalAcceptance,
    });
    return json({ order: orderView(order), quote }, 201);
  } },
  { method: 'POST', path: '/api/bot-plans/contracts/modules', access: 'user', handler: async ({ user, body }) => {
    const id = requireId(body);
    if (body.action === 'add') await addUnpaidModules(id, user.id, requireCodes(body));
    else if (body.action === 'remove') await removeModule(id, user.id, requireString(body, 'module', 40));
    else if (body.action === 'keep') await keepModule(id, user.id, requireString(body, 'module', 40));
    else throw new ValidationError('Ação inválida.', 'FIELD_INVALID');
    return one(id, user.id);
  } },
  { method: 'POST', path: '/api/bot-plans/contracts/cancel', access: 'user', handler: async ({ user, body }) => {
    const id = requireId(body);
    await cancelContract(id, user.id, { userId: user.id });
    await flushProviderCancels();
    return one(id, user.id);
  } },
  { method: 'POST', path: '/api/bot-plans/contracts/resume', access: 'user', handler: async ({ user, body }) => {
    await resumeContract(requireId(body), user.id);
    return one(requireId(body), user.id);
  } },
  { method: 'POST', path: '/api/bot-plans/contracts/auto-renew', access: 'user', handler: async ({ user, body }) => {
    rejectRawCardData(body);
    const id = requireId(body);
    if (body.enabled === false) {
      await disableAutoRenew(id, user.id);
    } else {
      const legal = requireLegalAcceptance(body);
      const contract = await requireContract(id, user.id);
      await enableAutoRenew(id, user.id, {
        cardToken: requireString(body, 'cardToken', 200), payer: parsePayer(body, contract.userEmail),
        key: requireString(body, 'idempotencyKey', 120), legalVersion: legal.version,
      });
    }
    return one(id, user.id);
  } },
  { method: 'POST', path: '/api/bot-plans/contracts/bot', access: 'user', handler: async ({ user, body }) => {
    const { botName, enabled } = await registerBot(requireId(body), user.id, body.token);
    return json({ botName, enabled });
  } },
  { method: 'GET', path: '/api/bot-plans/contracts/servers', access: 'user', handler: async ({ request, user, query }) =>
    json(await listServers(query.get('contractId') ?? '', user.id, await sessionToken(request))) },
  { method: 'POST', path: '/api/bot-plans/contracts/servers', access: 'user', handler: async ({ request, user, body }) => {
    await linkServer(requireId(body), user.id, await sessionToken(request), requireString(body, 'guildId', 25));
    return one(requireId(body), user.id);
  } },

  { method: 'GET', path: '/api/bot-plans/admin', access: 'support', handler: async () => json(await overview()) },
  { method: 'GET', path: '/api/bot-plans/admin/history', access: 'support', handler: async ({ query }) =>
    json(await contractHistory(query.get('contractId') ?? '')) },
  { method: 'POST', path: '/api/bot-plans/admin/grant', access: 'support', handler: async ({ user, body }) => {
    const change = body.revoke === true ? revokeGrant : grantModule;
    await change(requireId(body), user.id, requireString(body, 'module', 40), requireReason(body));
    return json({ ok: true });
  } },
  { method: 'POST', path: '/api/bot-plans/admin/cancel', access: 'support', handler: async ({ user, body }) => {
    await cancelContract(requireId(body), user.id, { reason: requireReason(body), now: body.now === true });
    await flushProviderCancels();
    return json({ ok: true });
  } },
  { method: 'POST', path: '/api/bot-plans/admin/unlink', access: 'support', handler: async ({ user, body }) => {
    await unlinkServer(requireId(body), user.id, requireReason(body));
    return json({ ok: true });
  } },
  { method: 'POST', path: '/api/bot-plans/admin/link', access: 'support', handler: async ({ user, body }) => {
    await linkLegacyGuild(requireId(body), user.id, requireString(body, 'guildId', 25), requireReason(body));
    return json({ ok: true });
  } },
  { method: 'POST', path: '/api/bot-plans/admin/adopt', access: 'support', handler: async ({ user, body }) => {
    const userId = requireString(body, 'userId', 20);
    if (!/^\d{17,20}$/.test(userId)) throw new ValidationError('O id do Discord tem de 17 a 20 números.', 'INVALID_USER');
    const prices = Object.entries((body.prices ?? {}) as Body);
    if (prices.some(([, cents]) => !Number.isSafeInteger(cents) || (cents as number) < 0 || (cents as number) > 100_000_000)) {
      throw new ValidationError('Preço inválido.', 'INVALID_PRICE');
    }
    const contractId = await adoptGuild(user.id, {
      guildId: requireString(body, 'guildId', 25), userId, email: requireEmail(body), interval: body.interval === 'year' ? 'year' : 'month',
      dueAt: requireString(body, 'dueAt', 40), reason: requireReason(body), prices: Object.fromEntries(prices) as Record<string, number>,
    });
    return json({ contractId }, 201);
  } },
  { method: 'PUT', path: '/api/bot-plans/admin/module', access: 'support', handler: async ({ user, body }) => {
    await saveModule(user.id, {
      code: requireString(body, 'code', 40), label: requireString(body, 'label', 40), description: optionalString(body, 'description', 300) ?? '',
      monthlyPriceCents: requireInt(body, 'monthlyPriceCents'), requires: requireCodes(body, 'requires'),
      active: body.active === true, sort: optionalInt(body, 'sort') ?? 100,
    });
    return json({ ok: true });
  } },
  { method: 'PUT', path: '/api/bot-plans/admin/settings', access: 'support', handler: async ({ user, body }) => {
    await saveSettings(user.id, {
      monthlyEnabled: body.monthlyEnabled === true, annualEnabled: body.annualEnabled === true,
      annualMonthsCharged: requireInt(body, 'annualMonthsCharged'), trialDays: requireInt(body, 'trialDays'),
      graceDays: requireInt(body, 'graceDays'), reminderDays: requireInt(body, 'reminderDays'),
    });
    return json({ ok: true });
  } },
  { method: 'PUT', path: '/api/bot-plans/admin/promotion', access: 'support', handler: async ({ user, body }) => {
    await savePromotion(user.id, {
      code: requireString(body, 'code', 30), percent: requireInt(body, 'percent'), cycles: optionalInt(body, 'cycles') ?? null,
      maxUses: optionalInt(body, 'maxUses') ?? null, expiresAt: optionalString(body, 'expiresAt', 40) ?? null, active: body.active === true,
    });
    return json({ ok: true });
  } },
];

/** Mesmo formato de /api/payments/checkout, para o checkout existente cobrar este pedido. */
function orderView(order: Awaited<ReturnType<typeof checkout>>['order']) {
  return order && {
    id: order.id, reference: order.reference, status: order.status, amountCents: order.amountCents,
    currency: order.currency, autoRenew: false, productCode: PRODUCT_CODE, productName: 'Assinatura do bot',
  };
}

export const BOT_PLANS_PATHS = [...new Set(ROUTES.map((route) => route.path))];

export async function routeBotPlansRequest(request: Request): Promise<Response> {
  if (!originAllowed(request)) return errorJson('FORBIDDEN_ORIGIN', 'Origem não permitida.', 403);
  const path = normalizePath(request.url);
  const matches = ROUTES.filter((route) => route.path === path);
  const route = matches.find((candidate) => candidate.method === request.method.toUpperCase());
  if (!route) return matches.length > 0 ? errorJson('METHOD_NOT_ALLOWED', 'Método não permitido.', 405) : errorJson('NOT_FOUND', 'Rota não existe.', 404);

  try {
    const user = route.access === 'public' ? { id: '', isAdmin: false } : await requireUser(request);
    if (route.access === 'support' && !user.isAdmin) throw new ForbiddenError('Só o suporte acessa esta área.', 'SUPPORT_ONLY');
    const body = route.method === 'GET' ? {} : await readJson(request);
    return await route.handler({ request, user, body, query: new URL(request.url, 'https://davimf.dev').searchParams });
  } catch (error) {
    if (error instanceof HostedBotError) return errorJson(error.code, error.message, error.status);
    return toErrorResponse(error);
  }
}
