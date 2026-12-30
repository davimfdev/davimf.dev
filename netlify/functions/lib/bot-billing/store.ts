/** Leitura e linhas das tabelas bot_plan_* e bot_contract*. */

import type { SqlClient, SqlRow } from '../db';
import { NotFoundError } from '../payments/domain/errors';
import { bool, isoDate, num, optionalNum, optionalStr, paymentsSql, str } from '../payments/infrastructure/db';
import type { Interval, Item, PlanModule } from './pricing';

export type PlanSettings = {
  monthlyEnabled: boolean;
  annualEnabled: boolean;
  annualMonthsCharged: number;
  trialDays: number;
  graceDays: number;
  reminderDays: number;
};

export type ContractStatus = 'PENDING' | 'TRIAL' | 'ACTIVE' | 'PAST_DUE' | 'SUSPENDED' | 'CANCELLED';

export type ContractModule = Item & { removeAt: string | null };

export type Contract = {
  id: string;
  userId: string;
  userEmail: string;
  status: ContractStatus;
  interval: Interval;
  periodStart: string | null;
  periodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  trialUsed: boolean;
  botUserId: string | null;
  guildId: string | null;
  guildName: string | null;
  promoCode: string | null;
  promoPercent: number | null;
  promoCyclesLeft: number | null;
  providerSubscriptionId: string | null;
  providerAmountCents: number | null;
  createdAt: string;
  modules: ContractModule[];
  /** Módulos liberados pelo suporte, fora da cobrança. */
  granted: string[];
};

/** Contratos com acesso ao bot. */
export const LIVE: ContractStatus[] = ['TRIAL', 'ACTIVE', 'PAST_DUE'];

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);

export async function loadCatalog(sql: SqlClient = paymentsSql): Promise<PlanModule[]> {
  const rows = await sql`SELECT * FROM bot_plan_modules ORDER BY sort, code`;
  return rows.map((row) => ({
    code: str(row.code), label: str(row.label), description: str(row.description),
    monthlyPriceCents: num(row.monthly_price_cents), requires: strings(row.requires),
    required: bool(row.required), active: bool(row.active), sort: num(row.sort),
  }));
}

export async function loadSettings(sql: SqlClient = paymentsSql): Promise<PlanSettings> {
  const [row] = await sql`SELECT * FROM bot_plan_settings`;
  return {
    monthlyEnabled: bool(row.monthly_enabled), annualEnabled: bool(row.annual_enabled),
    annualMonthsCharged: num(row.annual_months_charged), trialDays: num(row.trial_days),
    graceDays: num(row.grace_days), reminderDays: num(row.reminder_days),
  };
}

function toContract(row: SqlRow): Contract {
  return {
    id: str(row.id), userId: str(row.user_id), userEmail: str(row.user_email),
    status: str(row.status) as ContractStatus, interval: str(row.billing_interval) as Interval,
    periodStart: isoDate(row.period_start), periodEnd: isoDate(row.period_end),
    cancelAtPeriodEnd: bool(row.cancel_at_period_end), trialUsed: bool(row.trial_used),
    botUserId: optionalStr(row.bot_user_id), guildId: optionalStr(row.guild_id), guildName: optionalStr(row.guild_name),
    promoCode: optionalStr(row.promo_code), promoPercent: optionalNum(row.promo_percent),
    promoCyclesLeft: optionalNum(row.promo_cycles_left),
    providerSubscriptionId: optionalStr(row.provider_subscription_id),
    providerAmountCents: optionalNum(row.provider_amount_cents),
    createdAt: isoDate(row.created_at) ?? '', modules: [], granted: [],
  };
}

/** Completa as linhas de `bot_contracts` com módulos e liberações. */
export async function withModules(rows: SqlRow[], sql: SqlClient = paymentsSql): Promise<Contract[]> {
  const contracts = rows.map(toContract);
  if (contracts.length === 0) return contracts;
  const byId = new Map(contracts.map((contract) => [contract.id, contract]));
  const ids = [...byId.keys()];
  for (const row of await sql`
    SELECT m.* FROM bot_contract_modules m JOIN bot_plan_modules p ON p.code = m.module
     WHERE m.contract_id = ANY(${ids}::uuid[]) ORDER BY p.sort, p.code`) {
    byId.get(str(row.contract_id))?.modules.push({
      module: str(row.module), priceCents: num(row.price_cents), removeAt: isoDate(row.remove_at),
    });
  }
  for (const row of await sql`
    SELECT contract_id, module FROM bot_contract_grants
     WHERE contract_id = ANY(${ids}::uuid[]) AND revoked_at IS NULL ORDER BY id`) {
    byId.get(str(row.contract_id))?.granted.push(str(row.module));
  }
  return contracts;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** `userId`: só devolve se o contrato for desta pessoa. Sem diferença entre "não existe" e "não é seu". */
export async function requireContract(id: string, userId?: string, sql: SqlClient = paymentsSql): Promise<Contract> {
  const rows = UUID.test(id) ? await sql`SELECT * FROM bot_contracts WHERE id = ${id}` : [];
  const [contract] = await withModules(rows, sql);
  if (!contract || (userId !== undefined && contract.userId !== userId)) {
    throw new NotFoundError('Assinatura não encontrada.', 'CONTRACT_NOT_FOUND');
  }
  return contract;
}

/** Trava o contrato até o fim da transação: toda mudança de estado passa por aqui. */
export async function lockContract(tx: SqlClient, id: string, userId?: string): Promise<Contract> {
  if (UUID.test(id)) await tx`SELECT 1 FROM bot_contracts WHERE id = ${id} FOR UPDATE`;
  return requireContract(id, userId, tx);
}

/** `actor`: id do Discord ou 'system'. Nunca recebe token nem dado de pagamento. */
export async function logEvent(
  sql: SqlClient, contractId: string | null, actor: string, kind: string,
  data: Record<string, unknown> = {}, reason: string | null = null,
): Promise<void> {
  await sql`INSERT INTO bot_contract_events (contract_id, actor, kind, reason, data)
            VALUES (${contractId}, ${actor}, ${kind}, ${reason}, ${data}::jsonb)`;
}
