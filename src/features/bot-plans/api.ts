/**
 * Cliente das assinaturas do bot. Nenhuma função daqui envia preço: a tela manda os módulos e mostra o valor que o
 * servidor calculou. Só as rotas de administração definem preços.
 */

import { CURRENT_LEGAL_VERSION } from '../../content/legal';
import { call, type CheckoutOrder, type PayerInput } from '../checkout/api';

export type Interval = 'month' | 'year';
export type PlanModule = { code: string; label: string; description: string; monthlyPriceCents: number; required: boolean; requires: string[] };
export type PlanCatalog = { modules: PlanModule[]; intervals: Interval[]; annualMonthsCharged: number; trialDays: number; graceDays: number };
export type Quote = { items: Array<{ module: string; priceCents: number }>; subtotalCents: number; discountCents: number; totalCents: number };
export type PlanQuote = Quote & { interval: Interval; promo: { code: string; percent: number; cycles: number | null } | null };
export type ContractStatus = 'PENDING' | 'TRIAL' | 'ACTIVE' | 'PAST_DUE' | 'SUSPENDED' | 'CANCELLED';

export type Charge = {
  contractId: string; orderId: string; reference: string; kind: string; modules: string[]; amountCents: number; discountCents: number;
  auto: boolean; status: string; method: string; paidAt: string | null; periodStart: string | null; periodEnd: string | null; createdAt: string;
};

export type Contract = {
  id: string; status: ContractStatus; interval: Interval; periodEnd: string | null; cancelAtPeriodEnd: boolean;
  promoCode: string | null; promoPercent: number | null; promoCyclesLeft: number | null;
  modules: Array<{ code: string; label: string; priceCents: number; removeAt: string | null; required: boolean; keepable: boolean }>;
  granted: Array<{ code: string; label: string }>;
  nextAmountCents: number | null; graceEndsAt: string | null; canPay: boolean; autoRenew: boolean;
  guild: { id: string; name: string } | null;
  bot: { id: string; name?: string; enabled?: boolean; status?: string | null; suspended?: boolean } | null;
  charges: Charge[]; createdAt: string;
};

export type Server = { id: string; name: string; icon: string | null; admin: boolean };

const post = <T>(path: string, body: unknown, method = 'POST') => call<T>(`/api/bot-plans/${path}`, { method, body: JSON.stringify(body) });
const legalVersion = CURRENT_LEGAL_VERSION;

export const plansApi = {
  catalog: () => call<PlanCatalog>('/api/bot-plans/catalog'),
  quote: (modules: string[], interval: Interval, promo: string) => post<PlanQuote>('quote', { modules, interval, promo: promo || undefined }),
  contracts: () => call<{ contracts: Contract[] }>('/api/bot-plans/contracts').then(({ contracts }) => contracts),
  create: (input: { email: string; modules: string[]; interval: Interval; promo: string; trial: boolean }) =>
    post<{ contractId: string; order: CheckoutOrder | null }>('contracts', { ...input, promo: input.promo || undefined, legalVersion }),
  upgradeQuote: (contractId: string, modules: string[]) => post<Quote>('contracts/quote', { contractId, modules }),
  checkout: (contractId: string, kind: 'period' | 'upgrade', modules: string[] = []) =>
    post<{ order: CheckoutOrder | null; quote: Quote }>('contracts/checkout', { contractId, kind, modules, legalVersion }),
  addModules: (contractId: string, modules: string[]) => post('contracts/modules', { contractId, action: 'add', modules }),
  changeModule: (contractId: string, action: 'remove' | 'keep', module: string) => post('contracts/modules', { contractId, action, module }),
  cancel: (contractId: string) => post('contracts/cancel', { contractId }),
  resume: (contractId: string) => post('contracts/resume', { contractId }),
  autoRenewOff: (contractId: string) => post('contracts/auto-renew', { contractId, enabled: false }),
  autoRenewOn: (contractId: string, input: { cardToken: string; payer: PayerInput; idempotencyKey: string }) =>
    post('contracts/auto-renew', { contractId, enabled: true, legalVersion, ...input }),
  registerBot: (contractId: string, token: string) => post<{ botName: string; enabled: boolean }>('contracts/bot', { contractId, token }),
  servers: (contractId: string) => call<{ inviteUrl: string; servers: Server[] }>(`/api/bot-plans/contracts/servers?contractId=${encodeURIComponent(contractId)}`),
  linkServer: (contractId: string, guildId: string) => post('contracts/servers', { contractId, guildId }),
};

export type AdminContract = {
  id: string; userId: string; userEmail: string; status: ContractStatus; interval: Interval; periodEnd: string | null; cancelAtPeriodEnd: boolean;
  botUserId: string | null; guildId: string | null; guildName: string | null; promoCode: string | null;
  modules: Array<{ module: string; priceCents: number; removeAt: string | null }>; granted: string[]; mrrCents: number; attention: boolean;
};
export type AdminModule = PlanModule & { active: boolean; sort: number };
export type PlanSettings = {
  monthlyEnabled: boolean; annualEnabled: boolean; annualMonthsCharged: number; trialDays: number; graceDays: number; reminderDays: number;
};
export type Promotion = { code: string; percent: number; cycles: number | null; maxUses: number | null; expiresAt: string | null; active: boolean; uses: number };
export type LegacyGuild = { guildId: string; guildName: string; ownerId: string | null; clientName: string; hosted: boolean; disabledModules: string[] };
export type Overview = {
  totals: { clients: number; mrrCents: number; overdueCents: number; receivedCents: number; byStatus: Record<ContractStatus, number> };
  contracts: AdminContract[]; catalog: AdminModule[]; settings: PlanSettings; promotions: Promotion[]; legacy: LegacyGuild[];
};
export type ContractEvent = { actor: string; kind: string; reason: string | null; data: Record<string, unknown>; createdAt: string };

export const plansAdminApi = {
  overview: () => call<Overview>('/api/bot-plans/admin'),
  history: (contractId: string) => call<{ events: ContractEvent[]; charges: Charge[] }>(`/api/bot-plans/admin/history?contractId=${encodeURIComponent(contractId)}`),
  grant: (contractId: string, module: string, reason: string, revoke = false) => post('admin/grant', { contractId, module, reason, revoke }),
  cancel: (contractId: string, reason: string, now: boolean) => post('admin/cancel', { contractId, reason, now }),
  unlink: (contractId: string, reason: string) => post('admin/unlink', { contractId, reason }),
  link: (contractId: string, guildId: string, reason: string) => post('admin/link', { contractId, guildId, reason }),
  adopt: (input: { guildId: string; userId: string; email: string; interval: Interval; dueAt: string; reason: string; prices: Record<string, number> }) => post('admin/adopt', input),
  saveModule: (module: Omit<AdminModule, 'required'>) => post('admin/module', module, 'PUT'),
  saveSettings: (settings: PlanSettings) => post('admin/settings', settings, 'PUT'),
  savePromotion: (promotion: Omit<Promotion, 'uses'>) => post('admin/promotion', promotion, 'PUT'),
};

export const STATUS_LABEL: Record<ContractStatus, string> = {
  PENDING: 'Aguardando pagamento', TRIAL: 'Teste grátis', ACTIVE: 'Em dia', PAST_DUE: 'Vencida', SUSPENDED: 'Suspensa', CANCELLED: 'Encerrada',
};

export const CHARGE_LABEL: Record<string, string> = {
  PENDING: 'Aguardando', PROCESSING: 'Processando', PAID: 'Pago', DECLINED: 'Recusado', FAILED: 'Falhou', CANCELLED: 'Cancelado',
  EXPIRED: 'Expirado', REFUNDED: 'Reembolsado', PARTIALLY_REFUNDED: 'Reembolsado em parte', CHARGEBACK: 'Contestado',
};

export const formatDay = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '-');

/** "39,90" -> 3990. `null` quando não é um valor. */
export const toCents = (text: string): number | null => (/^\d{1,6}([.,]\d{1,2})?$/.test(text.trim()) ? Math.round(Number(text.trim().replace(',', '.')) * 100) : null);

/** Marcar traz o que o módulo exige; desmarcar leva junto quem depende dele. O servidor confere de novo. */
export function toggleModule(selected: string[], code: string, modules: PlanModule[]): string[] {
  if (!selected.includes(code)) return [...new Set([...selected, ...(modules.find((module) => module.code === code)?.requires ?? []), code])];
  return selected.filter((other) => other !== code && !modules.find((module) => module.code === other)?.requires.includes(code));
}
