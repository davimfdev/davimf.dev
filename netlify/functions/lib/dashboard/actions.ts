import { botSql, type DashboardSql } from '../botDb';
import { writeAudit, type AuditEntry } from './audit';
import { validateChannel } from './snapshots';
import type { GuildAccess } from './types';

export class ActionError extends Error {
  constructor(public status: 404 | 422, public code: string, public field?: string) { super(code); }
}

type Field = { max: number; required?: boolean; pattern?: RegExp };
const channelId: Field = { max: 20, required: true, pattern: /^\d{5,20}$/ };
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
  'bot-nick': { nick: { max: 32 } },
  'bot-name': { name: { max: 32, required: true, pattern: /^.{2,}$/ } },
  'bot-avatar': { url },
};

type ActionDeps = { sql: DashboardSql; audit: (entry: AuditEntry) => Promise<void> };
const defaults: ActionDeps = { sql: botSql, audit: (entry) => writeAudit(entry) };

/** Coloca o pedido na fila do bot do servidor. Quem configura o servidor pelo site pode pedir. */
export async function createAction(access: GuildAccess, kind: unknown, input: unknown, deps: ActionDeps = defaults): Promise<{ id: string }> {
  const fields = typeof kind === 'string' && Object.hasOwn(ACTIONS, kind) ? ACTIONS[kind] : undefined;
  if (!fields) throw new ActionError(422, 'INVALID_KIND');
  const data = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const payload: Record<string, string> = {};
  for (const [key, field] of Object.entries(fields)) {
    const value = typeof data[key] === 'string' ? (data[key] as string).trim() : '';
    if (!value && field.required) throw new ActionError(422, 'REQUIRED', key);
    if (value.length > field.max) throw new ActionError(422, 'TOO_LONG', key);
    if (value && field.pattern && !field.pattern.test(value)) throw new ActionError(422, 'INVALID_FORMAT', key);
    payload[key] = value;
  }
  if (payload.channelId) {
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
  await deps.audit({
    actorUserId: access.userId, accessLevel: access.accessLevel, targetGuildId: access.guildId,
    method: 'POST', route: '/api/bot-action', operation: String(kind), resourceType: 'dashboard_action',
    resourceId: id, changeSummary: payload, result: 'success',
  });
  return { id };
}

export async function readAction(access: GuildAccess, id: string | undefined, sql: DashboardSql = botSql) {
  if (!id || !/^\d{1,18}$/.test(id)) throw new ActionError(422, 'INVALID_ID');
  const [row] = await sql`SELECT status, result FROM dashboard_actions
    WHERE id = ${id} AND guild_id = ${access.guildId} AND user_id = ${access.userId}`;
  if (!row) throw new ActionError(404, 'NOT_FOUND');
  return { status: row.status, result: row.result };
}
