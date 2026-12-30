import { botSql, type DashboardSql } from '../botDb';
import { writeAudit, type AuditEntry } from './audit';
import { encryptToken } from './crypto';
import { validateChannel } from './snapshots';
import type { AccessLevel } from './types';

export class ActionError extends Error {
  constructor(public status: 403 | 404 | 422 | 429, public code: string, public field?: string) { super(code); }
}

/** `sealed`: vai criptografado para o bot e fica fora da auditoria. */
type Field = { max: number; required?: boolean; pattern?: RegExp; sealed?: true };
const channelId: Field = { max: 20, required: true, pattern: /^\d{5,20}$/ };
const snowflake: Field = { max: 20, required: true, pattern: /^\d{15,20}$/ };
const orderId = { max: 19, required: true, pattern: /^([0-9a-f]{12}|v\d{1,18})$/ };
const reportDays = { max: 2, required: true, pattern: /^(7|30|90)$/ };
const catalogId: Field = { max: 12, pattern: /^[0-9a-f]{12}$/ };
const benefitId: Field = { max: 18, required: true, pattern: /^\d+$/ };
const ticketId: Field = { ...catalogId, required: true };
const backupId: Field = { max: 36, required: true, pattern: /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/ };
const backupKeys: Field = { max: 60_000, required: true };
const automationId: Field = { max: 36, required: true, pattern: /^[0-9a-f-]{36}$/ };
const command = {
  name: { max: 70, required: true, pattern: /^\S+( \S+)?$/ }, options: { max: 12_000 }, channelId: { ...channelId, required: false },
};
/** Um modelo pronto (nome) ou do cliente (id do bot). O conteúdo quem confere é o bot, que também o guarda. */
const templateId: Field = { max: 20, pattern: /^[a-z0-9]+$/ };
const template: Field = { max: 60_000, required: true };
const templatePlan = { id: { ...templateId, required: true }, template, choices: { max: 12_000 }, overwrite: { max: 1, pattern: /^[01]$/ } };
const url: Field = { max: 500, required: true, pattern: /^https:\/\/\S+$/ };

/** O que o site pode pedir ao bot (os botões do /setup que agem no Discord) e os campos de cada pedido. */
const ACTIONS: Record<string, Record<string, Field>> = {
  'logs-quick-setup': {},
  'roles-quick-setup': {},
  'automod-sync': {},
  'verify-hide': {},
  'verify-reopen': {},
  'verify-panel': { channelId },
  'antispam-panel': { channelId },
  'self-role-panel': { channelId, panelId: { max: 60, required: true } },
  'ticket-panel': { channelId },
  'hierarchy-panel': { channelId },
  'finance-panel': { channelId },
  'actions-panel': { channelId },
  'recruit-panel': { channelId, description: { max: 1000 } },
  'welcome-image': { url },
  'ticket-images': { urls: { max: 2000, required: true, pattern: /^https:\/\/\S+(\s+https:\/\/\S+){0,3}$/ } },
  'bot-nick': { nick: { max: 32 } },
  'bot-name': { name: { max: 32, required: true, pattern: /^.{2,}$/ } },
  'bot-avatar': { url },
  // O bot rodando pelo site: a permissão de cada comando é conferida por ele, no Discord.
  commands: {},
  command,
  autocomplete: { ...command, focused: { max: 40, required: true } },
  component: { messageId: snowflake, customId: { max: 100, required: true }, values: { max: 4000 } },
  modal: { modalId: snowflake, values: { max: 50_000 } },
  wait: { id: snowflake },
  members: { query: { max: 100 }, sort: { max: 5, pattern: /^(xp|money|call)$/ }, page: { max: 5, pattern: /^\d+$/ } },
  member: { userId: snowflake },
  pix: {},
  'pix-save': {
    id: { max: 18, pattern: /^\d+$/ }, userId: { ...snowflake, required: false }, type: { max: 6, pattern: /^[A-Z]+$/ },
    value: { max: 80, required: true }, name: { max: 25, required: true },
  },
  'pix-delete': { id: { max: 18, required: true, pattern: /^\d+$/ } },
  'mp-save': { userId: { ...snowflake, required: false }, service: { max: 20, pattern: /^[a-z]+$/ }, token: { max: 420, required: true, sealed: true } },
  'mp-delete': { userId: snowflake },
  'mp-card': { userId: snowflake, max: { max: 2, required: true, pattern: /^(\d|1[0-2])$/ } },
  'mp-fee': { userId: snowflake, fee: { max: 5, required: true, pattern: /^\d{1,2}([.,]\d{1,2})?$/ } },
  security: {
    type: { max: 10, pattern: /^[a-z]+$/ }, status: { max: 10, pattern: /^[a-z]+$/ }, days: { max: 2, pattern: /^\d+$/ },
    userId: { ...snowflake, required: false }, page: { max: 5, pattern: /^\d+$/ },
  },
  'security-review': {
    id: { max: 18, required: true, pattern: /^\d+$/ }, decision: { max: 10, required: true, pattern: /^(confirm|dismiss|quarantine|contest)$/ }, note: { max: 500 },
  },
  'security-release': { userId: snowflake },
  catalog: {},
  'catalog-category': { id: catalogId, name: { max: 80, required: true } },
  'catalog-category-delete': { id: { ...catalogId, required: true } },
  'catalog-product': { id: catalogId, categoryId: catalogId, parentId: catalogId, name: { max: 80, required: true }, price: { max: 20, required: true }, description: { max: 200 } },
  'catalog-product-delete': { id: { ...catalogId, required: true } },
  'catalog-store': {
    id: { ...catalogId, required: true }, inStore: { max: 1, required: true, pattern: /^[01]$/ }, delivery: { max: 7, required: true, pattern: /^(manual|text|keys|role|benefit)$/ }, roleId: { ...snowflake, required: false },
    stock: { max: 6, pattern: /^\d+$/ }, content: { max: 4000, sealed: true },
    kind: { max: 7, pattern: /^(vip|upgrade|role|coins|item)$/ }, ref: { max: 60 }, from: { max: 60 }, days: { max: 4, pattern: /^\d+$/ }, amount: { max: 9, pattern: /^\d+$/ },
    recurring: { max: 1, pattern: /^[01]$/ },
  },
  'catalog-keys-clear': { id: { ...catalogId, required: true } },
  store: {},
  'store-receiver': { userId: snowflake },
  'store-panel': { channelId, description: { max: 1000 } },
  'store-coupon': { code: { max: 20, required: true }, discount: { max: 12, required: true }, maxUses: { max: 6, pattern: /^\d+$/ }, days: { max: 3, pattern: /^\d+$/ }, sellerId: { ...snowflake, required: false } },
  'store-coupon-delete': { code: { max: 20, required: true } },
  benefits: {},
  'benefit-retry': { id: benefitId },
  'benefit-resolve': { id: benefitId },
  'benefit-revoke': { id: benefitId },
  'store-report': { days: reportDays },
  'store-csv': { days: reportDays },
  orders: { filter: { max: 10, pattern: /^[a-z]+$/ }, buyerId: { ...snowflake, required: false }, page: { max: 5, pattern: /^\d+$/ } },
  order: { id: orderId },
  'order-handed': { id: orderId, handed: { max: 1, required: true, pattern: /^[01]$/ } },
  'order-resend': { id: orderId },
  'order-check': { id: orderId },
  'order-refund': { id: orderId },
  'order-refund-record': { id: orderId, value: { max: 15 } },
  customers: {},
  customer: { userId: snowflake },
  'customer-save': { userId: snowflake, contact: { max: 200, sealed: true }, note: { max: 1000, sealed: true } },
  commissions: {},
  'commission-rate': { userId: { ...snowflake, required: false }, percent: { max: 5, pattern: /^\d{1,2}([.,]\d{1,2})?$/ } },
  'commission-pay': { userId: snowflake, cents: { max: 12, required: true, pattern: /^\d+$/ } },
  // A central de tickets: o bot só mostra e só altera os tickets das equipes de quem pediu.
  tickets: {},
  'tickets-closed': { client: { max: 100 }, page: { max: 4, pattern: /^\d+$/ } },
  ticket: { id: ticketId },
  'ticket-reply': { id: ticketId, text: { max: 1800, required: true } },
  'ticket-update': { id: ticketId, field: { max: 8, required: true, pattern: /^(state|priority|tags|agent|category)$/ }, value: { max: 1000 } },
  'ticket-close': { id: ticketId, reason: { max: 400 } },
  'ticket-available': { on: { max: 1, required: true, pattern: /^[01]$/ } },
  'ticket-stats': { days: { max: 2, required: true, pattern: /^(0|7|30|90)$/ } },
  'ticket-ai': { id: ticketId, mode: { max: 7, required: true, pattern: /^(summary|reply)$/ } },
  templates: {},
  'template-preview': templatePlan,
  'template-apply': { ...templatePlan, seen: { max: 8, required: true, pattern: /^[0-9a-f]+$/ }, confirm: { max: 1, pattern: /^[01]$/ } },
  'template-save': { id: templateId, template },
  'template-delete': { id: { ...templateId, required: true } },
  // As regras das automações chegam em JSON; quem confere o que tem dentro é o bot.
  automations: {},
  'automation-save': { id: { ...automationId, required: false }, name: { max: 80, required: true }, definition: { max: 30_000, required: true } },
  'automation-state': { id: automationId, state: { max: 4, required: true, pattern: /^(off|test|on)$/ } },
  'automation-duplicate': { id: automationId },
  'automation-delete': { id: automationId },
  'automation-simulate': { definition: { max: 30_000, required: true }, sample: { max: 4000 } },
  'automation-runs': { id: { ...automationId, required: false }, before: { max: 18, pattern: /^\d+$/ } },
  vip: {},
  'vip-search': { query: { max: 100 }, page: { max: 5, pattern: /^\d+$/ } },
  'vip-call': { name: { max: 100, required: true } },
  'vip-role': { name: { max: 100, required: true }, color: { max: 7, pattern: /^#[0-9a-f]{6}$/i }, emoji: { max: 60 } },
  'vip-reveal': { on: { max: 1, required: true, pattern: /^[01]$/ } },
  'vip-access': { userId: snowflake, on: { max: 1, required: true, pattern: /^[01]$/ } },
  'vip-access-all': { on: { max: 1, required: true, pattern: /^[01]$/ } },
  'backup-create': {},
  'backup-diff': { id: backupId },
  'backup-preview': { id: backupId, keys: backupKeys },
  'backup-restore': { id: backupId, keys: backupKeys, hash: { max: 64, required: true, pattern: /^[0-9a-f]{64}$/ }, confirm: { max: 100 } },
  'backup-delete': { id: backupId },
  'backup-settings': {
    interval: { max: 3, required: true, pattern: /^\d+$/ }, keep: { max: 2, required: true, pattern: /^\d+$/ }, keepDays: { max: 3, required: true, pattern: /^\d+$/ },
  },
};

/** Só o dono. O suporte passa daqui porque pode ser o dono também: quem dá a palavra final é o bot, com o Discord. */
const OWNER_ACTIONS = new Set(['backup-restore', 'backup-delete', 'backup-settings']);

/** Abertos a qualquer pessoa logada: é o bot que confere se ela é vendedora, dona, VIP ou da equipe do ticket, e ele registra o que mudou. */
export const MEMBER_ACTIONS = new Set(['pix', 'pix-save', 'pix-delete', 'mp-save', 'mp-delete', 'mp-card', 'mp-fee', 'vip', 'vip-search', 'vip-call', 'vip-role', 'vip-reveal', 'vip-access', 'vip-access-all',
  'tickets', 'tickets-closed', 'ticket', 'ticket-reply', 'ticket-update', 'ticket-close', 'ticket-available', 'ticket-stats', 'ticket-ai']);

/** Só leem; não entram na auditoria. */
const READS = new Set(['commands', 'autocomplete', 'wait', 'members', 'member', 'catalog', 'store', 'store-report', 'store-csv', 'orders', 'order', 'order-check', 'customers', 'customer', 'commissions', 'benefits', 'security', 'backup-diff', 'backup-preview', 'templates', 'template-preview', 'automations', 'automation-simulate', 'automation-runs']);

type ActionDeps = { sql: DashboardSql; audit: (entry: AuditEntry) => Promise<void> };
const defaults: ActionDeps = { sql: botSql, audit: (entry) => writeAudit(entry) };

/** Coloca o pedido na fila do bot do servidor. Quem configura o servidor pelo site pode pedir. */
export async function createAction(access: { guildId: string; userId: string; accessLevel: AccessLevel | 'member' }, kind: unknown, input: unknown, deps: ActionDeps = defaults): Promise<{ id: string }> {
  const fields = typeof kind === 'string' && Object.hasOwn(ACTIONS, kind) ? ACTIONS[kind] : undefined;
  if (!fields) throw new ActionError(422, 'INVALID_KIND');
  if (OWNER_ACTIONS.has(String(kind)) && access.accessLevel === 'delegate') throw new ActionError(403, 'OWNER_ONLY');
  const data = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const payload: Record<string, string> = {};
  for (const [key, field] of Object.entries(fields)) {
    const value = typeof data[key] === 'string' ? (data[key] as string).trim() : '';
    if (!value && field.required) throw new ActionError(422, 'REQUIRED', key);
    if (value.length > field.max) throw new ActionError(422, 'TOO_LONG', key);
    if (value && field.pattern && !field.pattern.test(value)) throw new ActionError(422, 'INVALID_FORMAT', key);
    payload[key] = value;
  }
  // A chave do serviço de pagamento, o que a loja entrega e o cadastro do cliente: só o bot lê, nem a fila guarda aberto.
  for (const key in fields) if (fields[key].sealed && payload[key]) payload[key] = encryptToken(payload[key], 'BOT_TOKENS_KEY');
  if (access.accessLevel === 'member') {
    const [{ recent }] = await deps.sql`SELECT count(*)::int AS recent FROM dashboard_actions
      WHERE guild_id = ${access.guildId} AND user_id = ${access.userId} AND created_at > now() - interval '1 minute'`;
    if (Number(recent) >= 30) throw new ActionError(429, 'TOO_FAST');
  }
  // Nos comandos o bot confere o canal na hora; aqui é pela cópia, que pode ser antiga.
  if (fields.channelId?.required) {
    const [row] = await deps.sql`SELECT channel_id, type, bot_can_view, bot_can_send FROM guild_channels_snapshot
      WHERE guild_id = ${access.guildId} AND channel_id = ${payload.channelId}`;
    const valid = validateChannel(row && {
      channelId: String(row.channel_id), type: String(row.type), botCanView: Boolean(row.bot_can_view), botCanSend: Boolean(row.bot_can_send),
    }, true);
    if (!valid.ok) throw new ActionError(422, valid.code, 'channelId');
  }
  const rows = await deps.sql`INSERT INTO dashboard_actions (guild_id, user_id, kind, payload)
    VALUES (${access.guildId}, ${access.userId}, ${kind}, ${payload}::jsonb) RETURNING id`;
  const id = String(rows[0].id);
  if (READS.has(String(kind)) || access.accessLevel === 'member') return { id };
  // O que foi escrito num formulário pode ser pessoal: a auditoria guarda qual foi, não o conteúdo.
  // A lista de itens de uma restauração é enorme e já fica no histórico dela; o modelo também é grande e fica no bot.
  const changeSummary = Object.fromEntries(Object.entries(payload).filter(([key]) => !fields[key].sealed && !['values', 'note', 'keys', 'template', 'definition'].includes(key)));
  await deps.audit({
    actorUserId: access.userId, accessLevel: access.accessLevel, targetGuildId: access.guildId,
    method: 'POST', route: '/api/bot-action', operation: String(kind), resourceType: 'dashboard_action',
    resourceId: id, changeSummary, result: 'success',
  });
  return { id };
}

/** Segura a resposta por até 7s (a função tem 10s) para o site receber assim que o bot terminar ou contar o andamento. */
export async function readAction(owner: { guildId: string; userId: string }, id: string | undefined, sql: DashboardSql = botSql, holdMs = 7000) {
  if (!id || !/^\d{1,18}$/.test(id)) throw new ActionError(422, 'INVALID_ID');
  for (const until = Date.now() + holdMs; ;) {
    const [row] = await sql`SELECT status, result FROM dashboard_actions
      WHERE id = ${id} AND guild_id = ${owner.guildId} AND user_id = ${owner.userId}`;
    if (!row) throw new ActionError(404, 'NOT_FOUND');
    if (row.status === 'done' || row.status === 'failed' || row.result || Date.now() >= until) return { status: row.status, result: row.result };
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
}
