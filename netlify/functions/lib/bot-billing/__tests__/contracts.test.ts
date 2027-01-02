import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { VerifiedLegalAcceptance } from '../../payments/domain/types';
import { adoptGuild, grantModule, linkLegacyGuild, listCharges, overview, revokeGrant, saveModule, unlinkServer } from '../admin';
import { disableAutoRenew, enableAutoRenew, handleSubscriptionCharge, handleSubscriptionStatus } from '../autoRenew';
import {
  addUnpaidModules, cancelContract, checkout, createContract, keepModule, periodQuote, publicCatalog, publicQuote,
  removeModule, resumeContract, upgradeQuote, type NewContract,
} from '../contracts';
import { runBillingJob } from '../job';
import { linkServer, listServers, registerBot } from '../provisioning';
import { requireContract } from '../store';
import { startHarness } from './harness';

const legalAcceptance = { version: 'v1', acceptedAt: new Date().toISOString(), termsHash: 'a', privacyHash: 'b', refundHash: 'c' } as VerifiedLegalAcceptance;
const USER = '100000000000000001';
const GUILD = '900000000000000001';
const BOT = '800000000000000001';
const TOKEN = 'abc.def.ghi';

let h: Awaited<ReturnType<typeof startHarness>>;
beforeAll(async () => { process.env.BOT_TOKENS_KEY = randomBytes(32).toString('base64'); h = await startHarness(); }, 60_000);
afterAll(async () => { delete process.env.BOT_TOKENS_KEY; await h.stop(); });
beforeEach(() => h.reset());

const create = (overrides: Partial<NewContract> = {}) =>
  createContract({ userId: USER, email: 'cliente@example.com', modules: ['Sales'], interval: 'month', trial: false, ...overrides });

/** Pix pago e confirmado pelo provedor, como o webhook entrega. */
async function pay(contractId: string, kind: 'period' | 'upgrade' = 'period', modules: string[] = [], userId = USER) {
  const { order, quote } = await checkout(contractId, userId, { kind, modules, legalAcceptance });
  const product = await h.payments.requireProduct('bot-subscription');
  const view = await h.payments.createPix({ order: order!, product, payer: { email: 'cliente@example.com' } });
  await confirm(view.providerPaymentId!);
  return { order: order!, quote, paymentId: view.id, providerPaymentId: view.providerPaymentId! };
}
async function confirm(providerPaymentId: string, status: 'PAID' | 'CHARGEBACK' | 'REFUNDED' = 'PAID') {
  const result = { ...h.provider.payments.get(providerPaymentId)!, status };
  h.provider.payments.set(providerPaymentId, result);
  await h.payments.applyProviderResult(providerPaymentId, result);
}
const codes = async (id: string) => (await requireContract(id)).modules.map((item) => item.module);
const guild = async (id = GUILD) => (await h.bot`SELECT disabled_modules, subscription_status FROM guild_config WHERE guild_id = ${id}`)[0];
const hosted = async () => (await h.bot`SELECT enabled, billing_suspended, billing_managed, token_enc, client_name FROM hosted_bots`)[0];
const daysLeft = async (id: string) => Math.round((Date.parse((await requireContract(id)).periodEnd!) - Date.now()) / 86_400_000);

const discordApi = (async (url: string) => {
  const path = String(url);
  const body = path.includes('/applications/@me') ? { id: BOT, name: 'Loja', flags: (1 << 15) | (1 << 19), bot: { id: BOT, username: 'LojaBot' } }
    : path.includes('/users/@me/guilds') ? [{ id: GUILD, name: 'Cidade', icon: null, permissions: '8' }, { id: '900000000000000009', name: 'Alheio', icon: null, permissions: '8' }]
      : { username: 'LojaBot', avatar: null };
  return new Response(JSON.stringify(body), { status: 200 });
}) as typeof fetch;
const io = { fetchImpl: discordApi, userGuilds: async () => [{ id: GUILD, owner: true }, { id: '900000000000000009', permissions: '0' }] };

async function provision(contractId: string, userId = USER) {
  await registerBot(contractId, userId, TOKEN, io);
  await linkServer(contractId, userId, 'sessao', GUILD, io);
}

describe('compra', () => {
  it('Vendas leva Tickets e Base, com o preço do catálogo', async () => {
    const quote = await publicQuote({ modules: ['Sales'], interval: 'month' });
    expect(quote.items.map((item) => item.module)).toEqual(['Base', 'Tickets', 'Sales']);
    expect(quote.totalCents).toBe(3990 + 1500 + 2000);
    expect((await publicQuote({ modules: [], interval: 'year' })).totalCents).toBe(39_900);
    expect((await publicCatalog()).modules.find((item) => item.code === 'Sales')?.requires).toEqual(['Base', 'Tickets']);
  });

  it('recusa módulo e plano que não estão à venda', async () => {
    await expect(create({ modules: ['NaoExiste'] })).rejects.toMatchObject({ code: 'MODULE_UNAVAILABLE' });
    await h.site`UPDATE bot_plan_modules SET active = false WHERE code = 'Facs'`;
    await expect(create({ modules: ['Facs'] })).rejects.toMatchObject({ code: 'MODULE_UNAVAILABLE' });
    await h.site`UPDATE bot_plan_settings SET annual_enabled = false`;
    await expect(create({ interval: 'year' })).rejects.toMatchObject({ code: 'INTERVAL_UNAVAILABLE' });
  });

  it('só vale depois de pago, e o mesmo aviso não vale dois meses', async () => {
    const contract = await create();
    const { order, providerPaymentId } = await pay(contract.id);
    expect(order.amountCents).toBe(7490);
    expect((await requireContract(contract.id)).status).toBe('ACTIVE');
    const end = (await requireContract(contract.id)).periodEnd;

    await confirm(providerPaymentId);
    await confirm(providerPaymentId);
    expect((await requireContract(contract.id)).periodEnd).toBe(end);
    expect(h.emails.filter((email) => /aprovado|confirmado/i.test(email.subject))).toHaveLength(1);
  });

  it('valor diferente no provedor não ativa', async () => {
    const contract = await create();
    const { order } = await checkout(contract.id, USER, { kind: 'period', modules: [], legalAcceptance });
    const view = await h.payments.createPix({ order: order!, product: await h.payments.requireProduct('bot-subscription'), payer: { email: 'a@b.co' } });
    await h.payments.applyProviderResult(view.providerPaymentId!, { ...h.provider.payments.get(view.providerPaymentId!)!, status: 'PAID', amountCents: 100 });
    expect((await requireContract(contract.id)).status).toBe('PENDING');
  });

  it('abrir o pagamento de novo volta ao mesmo pedido; pedido velho não é pago', async () => {
    const contract = await create();
    const first = await checkout(contract.id, USER, { kind: 'period', modules: [], legalAcceptance });
    const second = await checkout(contract.id, USER, { kind: 'period', modules: [], legalAcceptance });
    expect(second.order?.id).toBe(first.order?.id);

    await h.site`UPDATE bot_contract_charges SET created_at = now() - interval '2 days'`;
    const product = await h.payments.requireProduct('bot-subscription');
    await expect(h.payments.createPix({ order: first.order!, product, payer: { email: 'a@b.co' } })).rejects.toMatchObject({ code: 'ORDER_STALE' });
  });

  it('assinatura de outra pessoa não existe para quem pergunta', async () => {
    const contract = await create();
    await expect(checkout(contract.id, 'outro', { kind: 'period', modules: [], legalAcceptance })).rejects.toMatchObject({ status: 404 });
    await expect(cancelContract(contract.id, 'outro', { userId: 'outro' })).rejects.toMatchObject({ status: 404 });
    await expect(requireContract('nao-e-uuid')).rejects.toMatchObject({ status: 404 });
  });
});

describe('preço e promoção', () => {
  it('mudar o catálogo não muda contrato existente; quem cancelou volta pelo preço do dia', async () => {
    const contract = await create({ modules: [] });
    await pay(contract.id);
    await h.site`UPDATE bot_plan_modules SET monthly_price_cents = 9990 WHERE code = 'Base'`;
    expect((await periodQuote(await requireContract(contract.id))).totalCents).toBe(3990);

    await cancelContract(contract.id, USER, { userId: USER, now: true });
    expect((await periodQuote(await requireContract(contract.id))).totalCents).toBe(9990);
  });

  it('o cupom vale pelas cobranças prometidas e uma vez por pessoa', async () => {
    await h.site`INSERT INTO bot_plan_promotions (code, percent, cycles) VALUES ('LANCA50', 50, 1)`;
    const contract = await create({ modules: [], promo: 'lanca50' });
    expect((await pay(contract.id)).order.amountCents).toBe(1995);
    expect((await periodQuote(await requireContract(contract.id))).totalCents).toBe(3990);
    await expect(create({ promo: 'LANCA50' })).rejects.toMatchObject({ code: 'PROMO_ALREADY_USED' });
    await expect(create({ promo: 'NADA' })).rejects.toMatchObject({ code: 'PROMO_INVALID' });
  });

  it('dois contratos pendentes não usam o mesmo cupom duas vezes', async () => {
    await h.site`INSERT INTO bot_plan_promotions (code, percent) VALUES ('SEMPRE10', 10)`;
    const [first, second] = [await create({ promo: 'SEMPRE10' }), await create({ promo: 'SEMPRE10' })];
    await pay(first.id);
    await expect(pay(second.id)).rejects.toMatchObject({ code: 'PROMO_ALREADY_USED' });
  });
});

describe('módulos', () => {
  it('adicionar cobra só o que falta do período e entra depois de pago', async () => {
    const contract = await create({ modules: [] });
    await pay(contract.id);
    await h.travel(contract.id, 15);
    const quote = await upgradeQuote(await requireContract(contract.id), ['Sales']);
    expect(quote.items.map((item) => item.module)).toEqual(['Tickets', 'Sales']);
    expect(quote.totalCents).toBeGreaterThan(3500 * 0.4);
    expect(quote.totalCents).toBeLessThan(3500 * 0.6);
    expect(await codes(contract.id)).toEqual(['Base']);

    const before = (await requireContract(contract.id)).periodEnd;
    await pay(contract.id, 'upgrade', ['Sales']);
    expect(await codes(contract.id)).toEqual(['Base', 'Tickets', 'Sales']);
    expect((await requireContract(contract.id)).periodEnd).toBe(before);
    expect((await periodQuote(await requireContract(contract.id))).totalCents).toBe(7490);
  });

  it('remover Tickets leva Vendas junto, no vencimento, e pode ser desfeito', async () => {
    const contract = await create();
    await pay(contract.id);
    await removeModule(contract.id, USER, 'Tickets');
    expect((await requireContract(contract.id)).modules.filter((item) => item.removeAt).map((item) => item.module)).toEqual(['Tickets', 'Sales']);
    expect((await periodQuote(await requireContract(contract.id))).totalCents).toBe(3990);

    await keepModule(contract.id, USER, 'Sales');
    expect((await requireContract(contract.id)).modules.some((item) => item.removeAt)).toBe(false);

    await removeModule(contract.id, USER, 'Sales');
    await h.travel(contract.id, 31);
    await runBillingJob();
    expect(await codes(contract.id)).toEqual(['Base', 'Tickets']);
    await expect(removeModule(contract.id, USER, 'Base')).rejects.toMatchObject({ code: 'MODULE_REQUIRED' });
  });

  it('renovar sem um módulo o mantém só até o fim do período já pago', async () => {
    const contract = await create();
    await pay(contract.id);
    const end = (await requireContract(contract.id)).periodEnd;
    await h.travel(contract.id, 20);
    await removeModule(contract.id, USER, 'Sales');
    await pay(contract.id);
    const renewed = await requireContract(contract.id);
    expect(Date.parse(renewed.periodEnd!)).toBeGreaterThan(Date.parse(end!));
    expect(renewed.modules.find((item) => item.module === 'Sales')?.removeAt).not.toBeNull();
    await expect(keepModule(contract.id, USER, 'Sales')).rejects.toMatchObject({ code: 'REMOVAL_FINAL' });
  });

  it('um módulo novo entra só pelo catálogo, sem mudar código', async () => {
    await saveModule('suporte', { code: 'Backup', label: 'Backup', description: '', monthlyPriceCents: 1000, requires: ['Tickets'], active: true, sort: 40 });
    expect((await publicQuote({ modules: ['Backup'], interval: 'month' })).totalCents).toBe(3990 + 1500 + 1000);
    await expect(saveModule('suporte', { code: 'Tickets', label: 'Tickets', description: '', monthlyPriceCents: 1, requires: ['Backup'], active: true, sort: 1 }))
      .rejects.toMatchObject({ code: 'CIRCULAR_REQUIREMENT' });
  });
});

describe('teste grátis', () => {
  it('uma vez por pessoa, e suspende no fim sem tolerância', async () => {
    const contract = await create({ trial: true });
    expect(contract.status).toBe('TRIAL');
    await addUnpaidModules(contract.id, USER, ['Facs']);
    expect(await codes(contract.id)).toContain('Facs');
    await expect(create({ trial: true })).rejects.toMatchObject({ code: 'TRIAL_USED' });
    await h.travel(contract.id, 8);
    await runBillingJob();
    expect((await requireContract(contract.id)).status).toBe('SUSPENDED');
  });

  it('pagar antes do fim soma ao que restava do teste', async () => {
    const contract = await create({ trial: true });
    await pay(contract.id);
    expect(await daysLeft(contract.id)).toBeGreaterThanOrEqual(7 + 28);
  });

  it('desligado no catálogo, não existe', async () => {
    await h.site`UPDATE bot_plan_settings SET trial_days = 0`;
    await expect(create({ trial: true })).rejects.toMatchObject({ code: 'TRIAL_DISABLED' });
  });
});

describe('provisionamento e bot', () => {
  it('o token só entra depois do pagamento, cifrado, e nunca aparece em registro', async () => {
    const contract = await create();
    await expect(registerBot(contract.id, USER, TOKEN, io)).rejects.toMatchObject({ code: 'CONTRACT_NOT_ACTIVE' });
    await pay(contract.id);
    await provision(contract.id);

    expect(await hosted()).toMatchObject({ enabled: true, billing_managed: true, billing_suspended: false, client_name: 'LojaBot' });
    expect(String((await hosted()).token_enc)).not.toContain(TOKEN);
    expect(await guild()).toEqual({ disabled_modules: ['Facs'], subscription_status: 'active' });
    const logs = JSON.stringify([await h.site`SELECT * FROM bot_contract_events`, await h.bot`SELECT * FROM dashboard_config_audit`]);
    expect(logs).not.toContain(TOKEN);
  });

  it('mostra só servidores que a pessoa administra e recusa os outros', async () => {
    const contract = await create();
    await pay(contract.id);
    await registerBot(contract.id, USER, TOKEN, io);
    expect((await listServers(contract.id, USER, 's', io)).servers.map((server) => server.id)).toEqual([GUILD]);
    await expect(linkServer(contract.id, USER, 's', '900000000000000009', io)).rejects.toMatchObject({ status: 403 });
  });

  it('um servidor tem um contrato, e um bot não entra na assinatura de outra pessoa', async () => {
    const [mine, other] = [await create(), await create({ userId: 'outro' })];
    await pay(mine.id);
    await pay(other.id, 'period', [], 'outro');
    await provision(mine.id);
    await expect(registerBot(other.id, 'outro', TOKEN, io)).rejects.toMatchObject({ code: 'BOT_TAKEN' });
    const second = await create();
    await pay(second.id);
    await registerBot(second.id, USER, TOKEN, io);
    await expect(linkServer(second.id, USER, 's', GUILD, io)).rejects.toMatchObject({ code: 'GUILD_TAKEN' });
  });

  it('banco do bot fora do ar não perde a ativação: a rotina repete', async () => {
    const contract = await create({ modules: [] });
    await pay(contract.id);
    await provision(contract.id);
    h.state.botDown = true;
    await pay(contract.id, 'upgrade', ['Facs']);
    expect(await codes(contract.id)).toContain('Facs');
    expect((await guild()).disabled_modules).toContain('Facs');
    h.state.botDown = false;
    await runBillingJob();
    expect((await guild()).disabled_modules).toEqual(['Sales', 'Tickets']);
  });

  it('servidor extra do bot assinado fica bloqueado; cliente antigo não é tocado', async () => {
    const contract = await create();
    await pay(contract.id);
    await provision(contract.id);
    await h.bot`INSERT INTO bot_instances (id, bot_user_id) SELECT id, bot_user_id FROM hosted_bots`;
    await h.bot`INSERT INTO bot_guilds (guild_id, guild_name, bot_instance_id, bot_present) SELECT 'extra', 'Extra', id, true FROM hosted_bots`;
    await h.bot`INSERT INTO bot_instances (id, bot_user_id, client_name) VALUES ('00000000-0000-0000-0000-000000000009', 'antigo', 'Antigo')`;
    await h.bot`INSERT INTO hosted_bots (id, bot_user_id, client_name, token_enc) VALUES ('00000000-0000-0000-0000-000000000009', 'antigo', 'Antigo', 'x')`;
    await h.bot`INSERT INTO bot_guilds (guild_id, guild_name, bot_instance_id, bot_present) VALUES ('velho', 'Velho', '00000000-0000-0000-0000-000000000009', true)`;
    await h.bot`INSERT INTO guild_config (guild_id, disabled_modules) VALUES ('velho', '["Facs"]')`;
    expect(await runBillingJob()).toEqual([]);
    expect((await guild('extra')).subscription_status).toBe('suspended');
    expect(await guild('velho')).toEqual({ disabled_modules: ['Facs'], subscription_status: null });
  });
});

describe('vencimento', () => {
  it('lembra, tolera, suspende e volta como estava ao pagar', async () => {
    const contract = await create();
    await pay(contract.id);
    await provision(contract.id);
    const left = await daysLeft(contract.id);

    await h.travel(contract.id, left - 2);
    await runBillingJob();
    await runBillingJob();
    expect(h.emails.filter((email) => email.subject.includes('vence em breve'))).toHaveLength(1);

    await h.travel(contract.id, 3);
    await runBillingJob();
    expect((await requireContract(contract.id)).status).toBe('PAST_DUE');
    expect((await guild()).subscription_status).toBe('active');
    await expect(upgradeQuote(await requireContract(contract.id), ['Facs'])).rejects.toMatchObject({ code: 'CONTRACT_NOT_ACTIVE' });

    await h.travel(contract.id, 5);
    await runBillingJob();
    expect((await requireContract(contract.id)).status).toBe('SUSPENDED');
    expect((await guild()).subscription_status).toBe('suspended');
    expect(await hosted()).toMatchObject({ enabled: true, billing_suspended: true });
    expect(h.emails.some((email) => email.subject.includes('suspenso'))).toBe(true);

    await pay(contract.id);
    expect(await guild()).toEqual({ disabled_modules: ['Facs'], subscription_status: 'active' });
    expect((await hosted()).billing_suspended).toBe(false);
    expect(await daysLeft(contract.id)).toBeGreaterThanOrEqual(28);
  });

  it('pagar não religa um bot que o suporte desligou', async () => {
    const contract = await create();
    await pay(contract.id);
    await provision(contract.id);
    await h.bot`UPDATE hosted_bots SET enabled = false`;
    await h.travel(contract.id, 40);
    await runBillingJob();
    await pay(contract.id);
    expect(await hosted()).toMatchObject({ enabled: false, billing_suspended: false });
  });

  it('um Pix pago cujo aviso se perdeu é conciliado antes de suspender', async () => {
    const contract = await create();
    const { order } = await checkout(contract.id, USER, { kind: 'period', modules: [], legalAcceptance });
    const view = await h.payments.createPix({ order: order!, product: await h.payments.requireProduct('bot-subscription'), payer: { email: 'a@b.co' } });
    h.provider.payments.set(view.providerPaymentId!, { ...h.provider.payments.get(view.providerPaymentId!)!, status: 'PAID' });
    await h.site`UPDATE payments SET created_at = now() - interval '1 hour'`;
    await runBillingJob();
    expect((await requireContract(contract.id)).status).toBe('ACTIVE');
  });

  it('cancelar vale até o fim do período e pode ser desfeito', async () => {
    const contract = await create();
    await pay(contract.id);
    await provision(contract.id);
    expect(await cancelContract(contract.id, USER, { userId: USER })).toMatchObject({ status: 'ACTIVE', cancelAtPeriodEnd: true });
    await resumeContract(contract.id, USER);
    expect((await requireContract(contract.id)).cancelAtPeriodEnd).toBe(false);

    await cancelContract(contract.id, USER, { userId: USER });
    await h.travel(contract.id, 32);
    await runBillingJob();
    expect((await requireContract(contract.id)).status).toBe('CANCELLED');
    expect((await guild()).subscription_status).toBe('suspended');

    await pay(contract.id);
    expect((await guild()).subscription_status).toBe('active');
  });
});

describe('reembolso e contestação', () => {
  it('reembolso do primeiro período encerra; o da renovação só devolve o tempo', async () => {
    const contract = await create();
    const first = await pay(contract.id);
    const end = (await requireContract(contract.id)).periodEnd;
    await h.travel(contract.id, 20);
    const second = await pay(contract.id);
    await h.payments.refund(second.paymentId);
    const after = await requireContract(contract.id);
    expect(after.status).toBe('ACTIVE');
    expect(Math.abs(Date.parse(after.periodEnd!) + 20 * 86_400_000 - Date.parse(end!))).toBeLessThan(2 * 86_400_000);

    await h.payments.refund(first.paymentId);
    expect((await requireContract(contract.id)).status).toBe('CANCELLED');
  });

  it('reembolso do adicional tira o módulo e quem depende dele', async () => {
    const contract = await create({ modules: [] });
    await pay(contract.id);
    const upgrade = await pay(contract.id, 'upgrade', ['Sales']);
    await h.payments.refund(upgrade.paymentId);
    expect(await codes(contract.id)).toEqual(['Base']);
  });

  it('contestação suspende, e o aviso repetido não desconta de novo', async () => {
    const contract = await create();
    const { providerPaymentId } = await pay(contract.id);
    await confirm(providerPaymentId, 'CHARGEBACK');
    await confirm(providerPaymentId, 'CHARGEBACK');
    expect((await requireContract(contract.id)).status).toBe('SUSPENDED');
  });

  it('reembolso parcial não mexe no contrato', async () => {
    const contract = await create();
    const { paymentId } = await pay(contract.id);
    await h.payments.refund(paymentId, 1000);
    expect((await requireContract(contract.id)).status).toBe('ACTIVE');
  });
});

describe('renovação automática', () => {
  const input = { cardToken: 'tok', payer: { email: 'a@b.co' }, key: 'k1', legalVersion: 'v1' };

  it('ligar não conta como pagamento; só a cobrança confirmada estende', async () => {
    const contract = await create();
    await pay(contract.id);
    const end = (await requireContract(contract.id)).periodEnd!;
    await enableAutoRenew(contract.id, USER, input);
    const id = (await requireContract(contract.id)).providerSubscriptionId!;
    expect(h.provider.subscriptions.get(id)).toMatchObject({ amountCents: 7490, startDate: end });
    expect((await requireContract(contract.id)).periodEnd).toBe(end);
    await expect(checkout(contract.id, USER, { kind: 'period', modules: [], legalAcceptance })).rejects.toMatchObject({ code: 'NOT_RENEWABLE_YET' });

    const charge = { id: '55', providerSubscriptionId: id, providerPaymentId: '777', status: 'PAID' as const, amountCents: 7490 };
    expect(await handleSubscriptionCharge({ ...charge, status: 'PENDING', providerPaymentId: null }, h.payments)).toBe(true);
    expect((await requireContract(contract.id)).periodEnd).toBe(end);

    await handleSubscriptionCharge(charge, h.payments);
    const renewed = (await requireContract(contract.id)).periodEnd!;
    expect(Date.parse(renewed)).toBeGreaterThan(Date.parse(end));
    await handleSubscriptionCharge(charge, h.payments);
    expect((await requireContract(contract.id)).periodEnd).toBe(renewed);
    expect((await listCharges([contract.id])).filter((item) => item.auto)).toHaveLength(1);
  });

  it('acompanha o valor, avisa recusa, e cobrança menor não estende', async () => {
    const contract = await create();
    await pay(contract.id);
    await enableAutoRenew(contract.id, USER, input);
    const id = (await requireContract(contract.id)).providerSubscriptionId!;
    await removeModule(contract.id, USER, 'Sales');
    await runBillingJob();
    expect(h.provider.subscriptions.get(id)?.amountCents).toBe(5490);

    const end = (await requireContract(contract.id)).periodEnd;
    await handleSubscriptionCharge({ id: '1', providerSubscriptionId: id, providerPaymentId: '9', status: 'DECLINED', amountCents: 5490 }, h.payments);
    expect(h.emails.some((email) => email.subject.includes('cobrar o seu cartão'))).toBe(true);
    await handleSubscriptionCharge({ id: '2', providerSubscriptionId: id, providerPaymentId: '10', status: 'PAID', amountCents: 100 }, h.payments);
    expect((await requireContract(contract.id)).periodEnd).toBe(end);
    expect((await overview()).contracts[0].attention).toBe(true);
  });

  it('desligar cancela no provedor e, se ele cair, a rotina repete', async () => {
    const contract = await create();
    await pay(contract.id);
    await enableAutoRenew(contract.id, USER, input);
    const id = (await requireContract(contract.id)).providerSubscriptionId!;
    h.provider.down = true;
    await disableAutoRenew(contract.id, USER);
    expect(h.provider.subscriptions.get(id)?.status).toBe('ACTIVE');
    h.provider.down = false;
    await runBillingJob();
    expect(h.provider.subscriptions.get(id)?.status).toBe('CANCELLED');
  });

  it('cancelada no provedor, é desligada aqui; a de outro produto não é nossa', async () => {
    const contract = await create();
    await pay(contract.id);
    await enableAutoRenew(contract.id, USER, input);
    const id = (await requireContract(contract.id)).providerSubscriptionId!;
    expect(await handleSubscriptionStatus(id, 'CANCELLED')).toBe(true);
    expect((await requireContract(contract.id)).providerSubscriptionId).toBeNull();
    expect(await handleSubscriptionStatus('de-outro-produto', 'ACTIVE')).toBe(false);
  });
});

describe('suporte', () => {
  it('liberação manual traz a dependência, registra o motivo e sai sem mexer no que é pago', async () => {
    const contract = await create({ modules: [] });
    await pay(contract.id);
    await provision(contract.id);
    await grantModule(contract.id, 'suporte', 'Sales', 'cortesia de lançamento');
    expect((await guild()).disabled_modules).toEqual(['Facs']);
    expect((await periodQuote(await requireContract(contract.id))).totalCents).toBe(3990);
    const [event] = await h.site`SELECT actor, reason FROM bot_contract_events WHERE kind = 'module-granted'`;
    expect(event).toEqual({ actor: 'suporte', reason: 'cortesia de lançamento' });

    await revokeGrant(contract.id, 'suporte', 'Tickets', 'fim da cortesia');
    expect((await guild()).disabled_modules).toEqual(['Facs', 'Sales', 'Tickets']);
  });

  it('vincula um cliente antigo com os módulos e o preço dele, sem cobrar', async () => {
    await h.bot`INSERT INTO bot_instances (id, bot_user_id, client_name) VALUES ('00000000-0000-0000-0000-000000000009', 'antigo', 'Antigo')`;
    await h.bot`INSERT INTO bot_guilds (guild_id, guild_name, bot_instance_id, bot_present) VALUES (${GUILD}, 'Velho', '00000000-0000-0000-0000-000000000009', true)`;
    await h.bot`INSERT INTO guild_config (guild_id, disabled_modules) VALUES (${GUILD}, '["Facs"]')`;
    expect((await overview()).legacy).toHaveLength(1);

    const id = await adoptGuild('suporte', {
      guildId: GUILD, userId: USER, email: 'a@b.co', interval: 'month', reason: 'cliente antigo', prices: { Base: 2000, Tickets: 0, Sales: 0 },
      dueAt: new Date(Date.now() + 10 * 86_400_000).toISOString(),
    });
    expect(await codes(id)).toEqual(['Base', 'Tickets', 'Sales']);
    expect((await periodQuote(await requireContract(id))).totalCents).toBe(2000);
    expect(await guild()).toEqual({ disabled_modules: ['Facs'], subscription_status: 'active' });
    expect((await overview()).legacy).toHaveLength(0);
    expect(await h.site`SELECT 1 FROM orders`).toHaveLength(0);

    await unlinkServer(id, 'suporte', 'vinculado errado');
    expect(await guild()).toEqual({ disabled_modules: ['Facs'], subscription_status: null });
  });

  /** Dois servidores no bot A e um no bot B, todos do mesmo cliente. */
  const legacy = async () => {
    for (const [n, bot, guilds] of [['a', '81', ['91', '92']], ['b', '82', ['93']]] as const) {
      const instance = `00000000-0000-4000-8000-00000000000${n}`;
      await h.bot`INSERT INTO bot_instances (id, client_name, bot_user_id) VALUES (${instance}, ${n}, ${bot})`;
      await h.bot`INSERT INTO hosted_bots (id, bot_user_id, client_name, token_enc) VALUES (${instance}, ${bot}, ${n}, 'x')`;
      for (const id of guilds) await h.bot`INSERT INTO bot_guilds (guild_id, bot_instance_id, guild_name) VALUES (${id}, ${instance}, ${id})`;
    }
  };
  const adopt = (guildId: string, prices: Record<string, number>, interval: 'month' | 'year' = 'month') => adoptGuild('suporte', {
    guildId, userId: USER, email: 'a@b.co', interval, reason: 'cliente antigo', prices, dueAt: new Date(Date.now() + 86_400_000).toISOString(),
  });

  it('um cliente pode ter vários servidores e bots, e uma assinatura sem servidor recebe outro', async () => {
    await legacy();
    const first = await adopt('91', { Base: 0 });
    await adopt('93', { Base: 0 });
    await unlinkServer(first, 'suporte', 'trocar de servidor');
    await expect(linkLegacyGuild(first, 'suporte', '93', 'trocar')).rejects.toMatchObject({ code: 'GUILD_NOT_FOUND' });
    await linkLegacyGuild(first, 'suporte', '92', 'trocar');
    await expect(linkLegacyGuild(first, 'suporte', '91', 'trocar')).rejects.toMatchObject({ code: 'GUILD_ALREADY_LINKED' });
    expect(await requireContract(first)).toMatchObject({ userId: USER, guildId: '92', botUserId: '81' });
    expect((await guild('92')).subscription_status).toBe('active');
    expect((await guild('91')).subscription_status).toBe(null);
    const { contracts, totals } = await overview();
    expect([contracts.length, totals.clients]).toEqual([2, 1]);
  });

  it('assinatura sem servidor e sem pagamento não recebe um', async () => {
    await legacy();
    await expect(linkLegacyGuild((await create()).id, 'suporte', '91', 'trocar')).rejects.toMatchObject({ code: 'CONTRACT_NOT_ACTIVE' });
    expect(await guild('91')).toBeUndefined();
  });

  it('contrato de R$ 0 renova sozinho, sem e-mail; o pago e o cancelado seguem vencendo', async () => {
    await legacy();
    const [free, paid, leaving] = [await adopt('91', { Base: 0 }), await adopt('92', { Base: 100 }), await adopt('93', { Base: 0 }, 'year')];
    await runBillingJob();
    expect(h.emails.map((email) => email.subject)).toEqual(['Sua assinatura vence em breve - 92']);
    await cancelContract(leaving, 'suporte', { reason: 'saiu' });
    // Ficou dois meses parado: continua do mesmo dia, com um vencimento no futuro.
    for (const id of [free, paid, leaving]) await h.travel(id, 62);
    await h.site`UPDATE bot_contracts SET status = 'SUSPENDED' WHERE id = ${free}`;
    h.emails.length = 0;
    expect(await runBillingJob()).toEqual([]);
    expect(await requireContract(free)).toMatchObject({ status: 'ACTIVE' });
    expect(await daysLeft(free)).toBeGreaterThanOrEqual(0);
    expect(await daysLeft(free)).toBeLessThanOrEqual(31);
    expect((await guild('91')).subscription_status).toBe('active');
    expect((await requireContract(leaving)).status).toBe('CANCELLED');
    expect((await requireContract(paid)).status).not.toBe('ACTIVE');
    expect(h.emails.some((email) => email.subject.endsWith('- 91'))).toBe(false);
    const { periodEnd } = await requireContract(free);
    await runBillingJob();
    expect((await requireContract(free)).periodEnd).toBe(periodEnd);
  });

  it('receita recorrente divide o anual, aplica desconto e ignora teste', async () => {
    await h.site`INSERT INTO bot_plan_promotions (code, percent) VALUES ('METADE', 50)`;
    const yearly = await create({ modules: [], interval: 'year' });
    await pay(yearly.id);
    const promo = await create({ userId: 'b', modules: [], promo: 'METADE' });
    await pay(promo.id, 'period', [], 'b');
    await create({ userId: 'c', trial: true });
    const { totals } = await overview();
    expect(totals.mrrCents).toBe(Math.round(39_900 / 12) + 1995);
    expect(totals.clients).toBe(3);
    expect(totals.receivedCents).toBe(39_900 + 1995);
  });
});

it('a migração pode ser reaplicada sem desfazer preço ajustado', async () => {
  await h.site`UPDATE bot_plan_modules SET monthly_price_cents = 4990 WHERE code = 'Base'`;
  await h.siteDb.exec(h.migration('100_bot_subscriptions.sql'));
  expect((await publicQuote({ modules: [], interval: 'month' })).totalCents).toBe(4990);
});
