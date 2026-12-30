import { randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { botSql, type DashboardSql } from '../botDb';
import { apiEnabled, EVENTS, SCOPES } from '../integrations/catalog';
import { newKey } from '../integrations/keys';
import { writeAudit, type AuditEntry } from './audit';
import { encryptToken } from './crypto';
import type { GuildAccess } from './types';

export class IntegrationsError extends Error {
  constructor(public status: 403 | 404 | 409 | 422, public code: string, public field?: string) { super(code); }
}

const MAX_INTEGRATIONS = 10;
const MAX_ACTIVE_KEYS = 5;
const MAX_WEBHOOKS = 10;

const id = z.string().min(1).max(64);
const snowflakes = z.array(z.string().regex(/^\d{15,20}$/)).max(50);

/** O bot confere de novo o endereço em que vai conectar; aqui é só para avisar cedo quem errou. */
export function isPublicHttps(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return url.protocol === 'https:' && !url.port && !url.username && !url.password && url.hostname.includes('.')
    && !/^[\d.]+$|^\[|\.(local|localhost|internal)\.?$/.test(url.hostname);
}

const INPUTS = {
  save: z.object({
    id: id.optional(), name: z.string().trim().min(1).max(60), enabled: z.boolean(),
    scopes: z.array(z.enum(Object.keys(SCOPES) as [keyof typeof SCOPES])), allowedRoleIds: snowflakes, allowedChannelIds: snowflakes,
    ratePerMinute: z.number().int().min(1).max(120), dailyQuota: z.number().int().min(1).max(20_000),
  }),
  delete: z.object({ id }),
  'key-create': z.object({ integrationId: id, expiresInDays: z.number().int().min(1).max(365).nullable() }),
  'key-rotate': z.object({ id, graceHours: z.union([z.literal(0), z.literal(1), z.literal(24)]) }),
  'key-revoke': z.object({ id }),
  'webhook-save': z.object({
    id: id.optional(), integrationId: id, url: z.string().max(500).refine(isPublicHttps), enabled: z.boolean(),
    events: z.array(z.enum(Object.keys(EVENTS) as [keyof typeof EVENTS])).min(1),
  }),
  'webhook-secret': z.object({ id }),
  'webhook-delete': z.object({ id }),
  'webhook-test': z.object({ id }),
  redeliver: z.object({ id: z.string().regex(/^\d{1,18}$/) }),
};
type Action = keyof typeof INPUTS;
type Input<A extends Action> = z.infer<(typeof INPUTS)[A]>;

type Deps = { sql: DashboardSql; audit: (entry: AuditEntry) => Promise<void> };
const defaults: Deps = { sql: botSql, audit: (entry) => writeAudit(entry) };

/** Uma chave da API age no servidor sem ninguém por perto: só o dono e o suporte mexem, delegado não. */
function requireManager(access: GuildAccess) {
  if (!access.canManageAccess) throw new IntegrationsError(403, 'INTEGRATIONS_FORBIDDEN');
}

export async function listIntegrations(access: GuildAccess, sql: DashboardSql = botSql) {
  requireManager(access);
  const [integrations, keys, webhooks] = await Promise.all([
    sql`SELECT i.id, i.name, i.enabled, i.scopes, i.allowed_role_ids AS "allowedRoleIds", i.allowed_channel_ids AS "allowedChannelIds",
        i.rate_per_minute AS "ratePerMinute", i.daily_quota AS "dailyQuota", COALESCE(u.requests, 0) AS "requestsToday"
      FROM integrations i LEFT JOIN integration_usage u ON u.integration_id = i.id AND u.period = 'day' AND u.bucket = date_trunc('day', now(), 'UTC')
      WHERE i.guild_id = ${access.guildId} ORDER BY i.created_at`,
    sql`SELECT k.id, k.integration_id AS "integrationId", k.created_at AS "createdAt", k.expires_at AS "expiresAt", k.last_used_at AS "lastUsedAt",
        CASE WHEN k.revoked_at IS NOT NULL THEN 'revoked' WHEN k.expires_at <= now() THEN 'expired' ELSE 'active' END AS status
      FROM integration_keys k JOIN integrations i ON i.id = k.integration_id WHERE i.guild_id = ${access.guildId} ORDER BY k.created_at DESC`,
    sql`SELECT w.id, w.integration_id AS "integrationId", w.url, w.events, w.enabled
      FROM integration_webhooks w JOIN integrations i ON i.id = w.integration_id WHERE i.guild_id = ${access.guildId} ORDER BY w.created_at`,
  ]);
  return {
    apiEnabled: apiEnabled(), scopes: SCOPES, events: EVENTS,
    integrations: integrations.map((row) => ({
      ...row, keys: keys.filter((key) => key.integrationId === row.id), webhooks: webhooks.filter((hook) => hook.integrationId === row.id),
    })),
  };
}

export async function integrationHistory(access: GuildAccess, integrationId: string, sql: DashboardSql = botSql) {
  requireManager(access);
  const [found] = await sql`SELECT id FROM integrations WHERE id = ${integrationId} AND guild_id = ${access.guildId}`;
  if (!found) throw new IntegrationsError(404, 'NOT_FOUND');
  const [requests, deliveries, usage] = await Promise.all([
    sql`SELECT id, key_id AS "keyId", operation, http_status AS "httpStatus", error_code AS "errorCode", duration_ms AS "durationMs", created_at AS "createdAt"
      FROM integration_requests WHERE integration_id = ${integrationId} ORDER BY created_at DESC LIMIT 50`,
    sql`SELECT d.id, d.webhook_id AS "webhookId", d.event_type AS "eventType", d.status, d.attempts, d.last_status AS "lastStatus", d.last_error AS "lastError",
        d.next_attempt_at AS "nextAttemptAt", d.created_at AS "createdAt"
      FROM integration_deliveries d JOIN integration_webhooks w ON w.id = d.webhook_id WHERE w.integration_id = ${integrationId} ORDER BY d.id DESC LIMIT 50`,
    sql`SELECT to_char(bucket AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, requests FROM integration_usage
      WHERE integration_id = ${integrationId} AND period = 'day' ORDER BY bucket DESC LIMIT 30`,
  ]);
  return { requests, deliveries, usage };
}

/** O que devolve `key` ou `secret` só mostra uma vez: nada disso é gravado aberto nem vai para a auditoria. */
export async function changeIntegrations(access: GuildAccess, action: unknown, raw: unknown, deps: Deps = defaults): Promise<{ id?: string; key?: string; secret?: string }> {
  requireManager(access);
  if (typeof action !== 'string' || !Object.hasOwn(INPUTS, action)) throw new IntegrationsError(422, 'INVALID_ACTION');
  const parsed = INPUTS[action as Action].safeParse(raw);
  if (!parsed.success) throw new IntegrationsError(422, 'INVALID_FIELD', String(parsed.error.issues[0].path[0] ?? ''));
  // Tirar acesso precisa funcionar mesmo com o módulo desligado.
  if (!['delete', 'key-revoke', 'webhook-delete'].includes(action)) {
    const [config] = await deps.sql`SELECT disabled_modules FROM guild_config WHERE guild_id = ${access.guildId}`;
    if (!config || (config.disabled_modules as string[]).includes('Integrations')) throw new IntegrationsError(409, 'MODULE_DISABLED');
  }
  const { result, summary } = await RUN[action as Action](access, parsed.data as never, deps.sql);
  await deps.audit({
    actorUserId: access.userId, accessLevel: access.accessLevel, targetGuildId: access.guildId, method: 'POST', route: '/api/bot-integrations',
    operation: action, resourceType: 'integration', resourceId: result.id, changeSummary: summary, result: 'success',
  });
  return result;
}

type Done = { result: { id?: string; key?: string; secret?: string }; summary: Record<string, unknown> };

function one(rows: Record<string, unknown>[], status: 404 | 409 = 404, code = 'NOT_FOUND'): Record<string, unknown> {
  if (!rows.length) throw new IntegrationsError(status, code);
  return rows[0];
}

/** Toda query amarra o id ao servidor de `access`: um id de outro servidor é como se não existisse. */
const RUN: { [A in Action]: (access: GuildAccess, input: Input<A>, sql: DashboardSql) => Promise<Done> } = {
  async save(access, input, sql) {
    const { id: existing, ...summary } = input;
    if (existing) {
      one(await sql`UPDATE integrations SET name = ${input.name}, enabled = ${input.enabled}, scopes = ${input.scopes}::text[],
          allowed_role_ids = ${input.allowedRoleIds}::text[], allowed_channel_ids = ${input.allowedChannelIds}::text[],
          rate_per_minute = ${input.ratePerMinute}, daily_quota = ${input.dailyQuota}, updated_at = now()
        WHERE id = ${existing} AND guild_id = ${access.guildId} RETURNING id`);
      return { result: { id: existing }, summary };
    }
    const created = randomUUID();
    one(await sql`INSERT INTO integrations (id, guild_id, name, enabled, scopes, allowed_role_ids, allowed_channel_ids, rate_per_minute, daily_quota, created_by)
      SELECT ${created}, ${access.guildId}, ${input.name}, ${input.enabled}, ${input.scopes}::text[], ${input.allowedRoleIds}::text[], ${input.allowedChannelIds}::text[],
        ${input.ratePerMinute}, ${input.dailyQuota}, ${access.userId}
      WHERE (SELECT count(*) FROM integrations WHERE guild_id = ${access.guildId}) < ${MAX_INTEGRATIONS} RETURNING id`, 409, 'LIMIT_REACHED');
    return { result: { id: created }, summary };
  },

  async delete(access, input, sql) {
    const row = one(await sql`DELETE FROM integrations WHERE id = ${input.id} AND guild_id = ${access.guildId} RETURNING name`);
    return { result: { id: input.id }, summary: { name: row.name } };
  },

  async 'key-create'(access, input, sql) {
    const created = newKey();
    one(await sql`SELECT id FROM integrations WHERE id = ${input.integrationId} AND guild_id = ${access.guildId}`);
    one(await sql`INSERT INTO integration_keys (id, integration_id, secret_hash, created_by, expires_at)
      SELECT ${created.id}, ${input.integrationId}, ${created.secretHash}, ${access.userId}, now() + ${input.expiresInDays}::int * interval '1 day'
      WHERE (SELECT count(*) FROM integration_keys WHERE integration_id = ${input.integrationId} AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())) < ${MAX_ACTIVE_KEYS}
      RETURNING id`, 409, 'LIMIT_REACHED');
    return { result: { id: created.id, key: created.key }, summary: { integrationId: input.integrationId, expiresInDays: input.expiresInDays } };
  },

  /** Uma instrução só: a chave nova nasce com a mesma duração da antiga, e a antiga morre no fim da carência. */
  async 'key-rotate'(access, input, sql) {
    const created = newKey();
    one(await sql`WITH old AS (
        SELECT k.id, k.integration_id, k.expires_at - k.created_at AS lifetime FROM integration_keys k JOIN integrations i ON i.id = k.integration_id
        WHERE k.id = ${input.id} AND i.guild_id = ${access.guildId} AND k.revoked_at IS NULL AND (k.expires_at IS NULL OR k.expires_at > now()) FOR UPDATE OF k
      ), ended AS (
        UPDATE integration_keys k SET expires_at = LEAST(k.expires_at, now() + ${input.graceHours}::int * interval '1 hour') FROM old WHERE k.id = old.id
      ) INSERT INTO integration_keys (id, integration_id, secret_hash, created_by, expires_at)
        SELECT ${created.id}, integration_id, ${created.secretHash}, ${access.userId}, now() + lifetime FROM old RETURNING id`);
    return { result: { id: created.id, key: created.key }, summary: { replaces: input.id, graceHours: input.graceHours } };
  },

  async 'key-revoke'(access, input, sql) {
    one(await sql`UPDATE integration_keys k SET revoked_at = COALESCE(k.revoked_at, now()) FROM integrations i
      WHERE k.id = ${input.id} AND i.id = k.integration_id AND i.guild_id = ${access.guildId} RETURNING k.id`);
    return { result: { id: input.id }, summary: {} };
  },

  async 'webhook-save'(access, input, sql) {
    // O caminho da URL pode ter um segredo do outro sistema: a auditoria guarda só o endereço do servidor.
    const summary = { integrationId: input.integrationId, host: new URL(input.url).hostname, events: input.events, enabled: input.enabled };
    if (input.id) {
      one(await sql`UPDATE integration_webhooks w SET url = ${input.url}, events = ${input.events}::text[], enabled = ${input.enabled}, updated_at = now()
        FROM integrations i WHERE w.id = ${input.id} AND i.id = w.integration_id AND i.id = ${input.integrationId} AND i.guild_id = ${access.guildId} RETURNING w.id`);
      return { result: { id: input.id }, summary };
    }
    const created = randomUUID();
    const secret = newSecret();
    one(await sql`SELECT id FROM integrations WHERE id = ${input.integrationId} AND guild_id = ${access.guildId}`);
    one(await sql`INSERT INTO integration_webhooks (id, integration_id, url, events, secret_enc, enabled, created_by)
      SELECT ${created}, ${input.integrationId}, ${input.url}, ${input.events}::text[], ${encryptToken(secret, 'BOT_TOKENS_KEY')}, ${input.enabled}, ${access.userId}
      WHERE (SELECT count(*) FROM integration_webhooks w JOIN integrations i ON i.id = w.integration_id WHERE i.guild_id = ${access.guildId}) < ${MAX_WEBHOOKS}
      RETURNING id`, 409, 'LIMIT_REACHED');
    return { result: { id: created, secret }, summary };
  },

  async 'webhook-secret'(access, input, sql) {
    const secret = newSecret();
    one(await sql`UPDATE integration_webhooks w SET secret_enc = ${encryptToken(secret, 'BOT_TOKENS_KEY')}, updated_at = now() FROM integrations i
      WHERE w.id = ${input.id} AND i.id = w.integration_id AND i.guild_id = ${access.guildId} RETURNING w.id`);
    return { result: { id: input.id, secret }, summary: {} };
  },

  async 'webhook-delete'(access, input, sql) {
    one(await sql`DELETE FROM integration_webhooks w USING integrations i
      WHERE w.id = ${input.id} AND i.id = w.integration_id AND i.guild_id = ${access.guildId} RETURNING w.id`);
    return { result: { id: input.id }, summary: {} };
  },

  async 'webhook-test'(access, input, sql) {
    const eventId = `evt_${randomUUID().replace(/-/g, '')}`;
    const body = JSON.stringify({ id: eventId, type: 'ping', guild_id: access.guildId, created_at: new Date().toISOString(), data: {} });
    one(await sql`INSERT INTO integration_deliveries (webhook_id, guild_id, event_id, event_type, body)
      SELECT w.id, i.guild_id, ${eventId}, 'ping', ${body} FROM integration_webhooks w JOIN integrations i ON i.id = w.integration_id
      WHERE w.id = ${input.id} AND i.guild_id = ${access.guildId} AND w.enabled AND i.enabled RETURNING id`, 409, 'WEBHOOK_DISABLED');
    return { result: { id: input.id }, summary: {} };
  },

  async redeliver(access, input, sql) {
    // created_at novo: o bot não entrega notícia com mais de 3 dias, e aqui alguém pediu.
    one(await sql`UPDATE integration_deliveries SET status = 'pending', attempts = 0, next_attempt_at = now(), created_at = now(), delivered_at = NULL
      WHERE id = ${input.id} AND guild_id = ${access.guildId} AND status <> 'pending' RETURNING id`, 409, 'ALREADY_PENDING');
    return { result: { id: input.id }, summary: {} };
  },
};

const newSecret = () => `whsec_${randomBytes(32).toString('base64url')}`;
