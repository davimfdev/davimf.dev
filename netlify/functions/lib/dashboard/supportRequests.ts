import { botSql, type DashboardSql } from '../botDb';
import { writeAudit, type AuditEntry } from './audit';
import type { GuildAccess } from './types';

export class SupportRequestError extends Error {
  constructor(public status: 403 | 404 | 422, public code: string) { super(code); }
}

type SupportDeps = { sql: DashboardSql; audit: (entry: AuditEntry) => Promise<void> };
const defaults: SupportDeps = { sql: botSql, audit: (entry) => writeAudit(entry) };

/** Pede ao bot um convite ou o cargo temporário, sempre para quem está logado. Só o suporte global pode. */
export async function createSupportRequest(access: GuildAccess, kind: unknown, deps: SupportDeps = defaults): Promise<{ id: string }> {
  if (access.accessLevel !== 'support') throw new SupportRequestError(403, 'SUPPORT_ONLY');
  if (kind !== 'invite' && kind !== 'access') throw new SupportRequestError(422, 'INVALID_KIND');
  const rows = await deps.sql`INSERT INTO support_requests (guild_id, user_id, kind)
    VALUES (${access.guildId}, ${access.userId}, ${kind}) RETURNING id`;
  const id = String(rows[0].id);
  await deps.audit({
    actorUserId: access.userId, accessLevel: access.accessLevel, targetGuildId: access.guildId,
    method: 'POST', route: '/api/bot-support', operation: `support-${kind}`, resourceType: 'support_request',
    resourceId: id, changeSummary: { kind }, result: 'success',
  });
  return { id };
}

export async function readSupportRequest(access: GuildAccess, id: string | undefined, sql: DashboardSql = botSql) {
  if (access.accessLevel !== 'support') throw new SupportRequestError(403, 'SUPPORT_ONLY');
  if (!id || !/^\d{1,18}$/.test(id)) throw new SupportRequestError(422, 'INVALID_ID');
  const rows = await sql`SELECT status, result, expires_at FROM support_requests
    WHERE id = ${id} AND guild_id = ${access.guildId} AND user_id = ${access.userId}`;
  if (!rows[0]) throw new SupportRequestError(404, 'NOT_FOUND');
  return { status: rows[0].status, result: rows[0].result, expiresAt: rows[0].expires_at };
}
