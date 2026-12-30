import { randomUUID } from 'node:crypto';
import { botSql, type DashboardSql, type SqlRow } from '../botDb';
import { writeAudit, type AuditEntry } from './audit';
import { encryptToken } from './crypto';

export class HostedBotError extends Error {
  constructor(public status: 404 | 422 | 502, public code: string, message: string) { super(message); }
}

export type HostedDeps = { sql: DashboardSql; audit: (entry: AuditEntry) => Promise<void>; fetchImpl: typeof fetch };
export const defaults: HostedDeps = { sql: botSql, audit: (entry) => writeAudit(entry), fetchImpl: (...args) => fetch(...args) };

// Bits de application.flags; o segundo de cada par é o de bots em menos de 100 servidores.
const MEMBERS_INTENT = (1 << 14) | (1 << 15);
const MESSAGE_CONTENT_INTENT = (1 << 18) | (1 << 19);

export const audit = (deps: HostedDeps, userId: string, method: string, botUserId: string, operation: string, changeSummary: Record<string, unknown>, route = '/api/bot-hosted', accessLevel: 'support' | 'owner' = 'support') =>
  deps.audit({
    actorUserId: userId, accessLevel, targetGuildId: 'global', method, route,
    operation, resourceType: 'hosted_bot', resourceId: botUserId, changeSummary, result: 'success',
  });

/** Chama o Discord como o próprio bot. Recusas viram uma frase para mostrar na tela. */
export async function discord(token: string, path: string, fetchImpl: typeof fetch, method = 'GET', body?: unknown): Promise<Response> {
  let response: Response;
  try {
    response = await fetchImpl(`https://discord.com/api/v10${path}`, {
      method, headers: { Authorization: `Bot ${token}`, ...(body !== undefined && { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new HostedBotError(502, 'DISCORD_UNAVAILABLE', 'O Discord não respondeu. Tente de novo em instantes.');
  }
  if (response.ok) return response;
  if (response.status === 401) throw new HostedBotError(422, 'INVALID_TOKEN', 'O Discord recusou o token deste bot.');
  if (response.status === 429) throw new HostedBotError(422, 'RATE_LIMITED', RATE_LIMITED);
  if (response.status >= 500) throw new HostedBotError(502, 'DISCORD_UNAVAILABLE', 'O Discord não respondeu. Tente de novo em instantes.');
  const reason = firstReason(await response.json().catch(() => null));
  throw new HostedBotError(422, 'DISCORD_REJECTED', REASONS[reason.code] ?? `O Discord recusou: ${reason.message}`);
}

const RATE_LIMITED = 'O Discord limita estas trocas (cerca de 2 por hora). Espere um pouco e tente de novo.';
const REASONS: Record<string, string> = {
  USERNAME_RATE_LIMIT: RATE_LIMITED,
  AVATAR_RATE_LIMIT: RATE_LIMITED,
  BANNER_RATE_LIMIT: RATE_LIMITED,
  USERNAME_TOO_MANY_USERS: 'Muita gente já usa este nome. Escolha outro.',
  USERNAME_INVALID_CONTAINS: 'O Discord não aceita este nome. Escolha outro.',
};

/** O Discord aninha o motivo real: { errors: { username: { _errors: [{ code, message }] } } }. */
function firstReason(body: unknown): { code: string; message: string } {
  const top = body as { errors?: unknown; message?: string } | null;
  const dig = (node: unknown): { code: string; message: string } | undefined => {
    if (!node || typeof node !== 'object') return undefined;
    const own = (node as { _errors?: Array<{ code: string; message: string }> })._errors?.[0];
    if (own) return own;
    for (const child of Object.values(node)) { const found = dig(child); if (found) return found; }
    return undefined;
  };
  return dig(top?.errors) ?? { code: '', message: top?.message ?? 'pedido inválido.' };
}

/** Nunca devolve o token, nem cifrado. */
export async function listHostedBots(sql: DashboardSql = botSql): Promise<SqlRow[]> {
  return sql`
    SELECT b.id, b.bot_user_id AS "botUserId", b.client_name AS "clientName", b.enabled,
           b.billing_suspended AS "billingSuspended",
           b.status, b.status_detail AS "statusDetail",
           coalesce(b.status_at > now() - interval '2 minutes', false) AS "statusFresh",
           coalesce((SELECT array_agg(g.guild_name ORDER BY g.guild_name) FROM bot_guilds g
                      WHERE g.bot_instance_id = b.id AND g.bot_present), '{}') AS guilds
      FROM hosted_bots b ORDER BY b.client_name`;
}

/**
 * Cadastra um bot ou, se ele já estiver cadastrado, troca o token e o nome.
 *
 * `customer`: quem envia é o dono da assinatura, não o suporte. O nome vem do próprio bot, o nome que o suporte já
 * tiver dado fica, e `authorize` decide se este bot pode entrar, antes de qualquer gravação.
 */
export async function saveHostedBot(
  userId: string, token: unknown, clientName: unknown, deps: HostedDeps = defaults,
  customer?: { authorize: (botUserId: string) => Promise<void> },
) {
  const given = typeof clientName === 'string' ? clientName.trim() : '';
  const value = typeof token === 'string' ? token.trim() : '';
  if (!customer && (!given || given.length > 80)) throw new HostedBotError(422, 'INVALID_NAME', 'Informe o nome do cliente (até 80 caracteres).');
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(value)) throw new HostedBotError(422, 'INVALID_TOKEN', 'Isso não parece um token de bot do Discord.');

  const response = await discord(value, '/applications/@me', deps.fetchImpl);
  const app = await response.json() as { id: string; name: string; flags?: number; bot?: { id: string; username: string } };
  const flags = app.flags ?? 0;
  if (!(flags & MEMBERS_INTENT) || !(flags & MESSAGE_CONTENT_INTENT)) {
    throw new HostedBotError(422, 'INTENTS_DISABLED', 'Ligue Server Members Intent e Message Content Intent deste bot no Discord Developer Portal e tente de novo.');
  }

  const botUserId = app.bot?.id ?? app.id;
  await customer?.authorize(botUserId);
  const name = customer ? (app.bot?.username ?? app.name).slice(0, 80) : given;
  // Reaproveita a identidade antiga: é ela que dá ao bot acesso às configurações dos servidores dele.
  const known = await deps.sql`
    SELECT i.id FROM bot_instances i LEFT JOIN bot_guilds g ON g.bot_instance_id = i.id
     WHERE i.bot_user_id = ${botUserId}
     GROUP BY i.id ORDER BY max(g.last_seen_at) DESC NULLS LAST LIMIT 1`;
  const id = known[0] ? String(known[0].id) : randomUUID();
  // Bot que já rodou entra suspenso: ligar agora duplicaria as respostas e começaria sem os dados locais dele.
  const saved = await deps.sql`
    INSERT INTO hosted_bots (id, bot_user_id, client_name, token_enc, enabled, billing_managed)
    VALUES (${id}, ${botUserId}, ${name}, ${encryptToken(value, 'BOT_TOKENS_KEY')}, ${known.length === 0}, ${Boolean(customer) && known.length === 0})
    ON CONFLICT (bot_user_id) DO UPDATE SET client_name = CASE WHEN ${Boolean(customer)}::boolean THEN hosted_bots.client_name ELSE EXCLUDED.client_name END, token_enc = EXCLUDED.token_enc
    RETURNING enabled, (xmax = 0) AS created`;
  const created = Boolean(saved[0].created);
  await audit(deps, userId, 'POST', botUserId, created ? 'add-bot' : 'replace-token', { clientName: name },
    customer ? '/api/bot-plans/contracts/bot' : undefined, customer ? 'owner' : undefined);
  return { botUserId, botName: app.bot?.username ?? app.name, created, enabled: Boolean(saved[0].enabled) };
}

export async function setHostedBotEnabled(userId: string, botUserId: unknown, enabled: unknown, deps: HostedDeps = defaults) {
  if (typeof botUserId !== 'string' || typeof enabled !== 'boolean') throw new HostedBotError(422, 'INVALID_BOT', 'Pedido inválido.');
  const rows = await deps.sql`
    UPDATE hosted_bots SET enabled = ${enabled}, status = NULL, status_detail = NULL, status_at = NULL
     WHERE bot_user_id = ${botUserId} RETURNING id`;
  if (!rows[0]) throw new HostedBotError(404, 'BOT_NOT_FOUND', 'Bot não encontrado.');
  if (!enabled) await hideGuilds(rows[0].id, deps);
  await audit(deps, userId, 'PATCH', botUserId, enabled ? 'activate-bot' : 'suspend-bot', {});
}

/** Apaga só o cadastro e o token. As configurações dos servidores ficam no banco. */
export async function removeHostedBot(userId: string, botUserId: unknown, deps: HostedDeps = defaults) {
  if (typeof botUserId !== 'string') throw new HostedBotError(422, 'INVALID_BOT', 'Pedido inválido.');
  const rows = await deps.sql`DELETE FROM hosted_bots WHERE bot_user_id = ${botUserId} RETURNING id`;
  if (!rows[0]) throw new HostedBotError(404, 'BOT_NOT_FOUND', 'Bot não encontrado.');
  await hideGuilds(rows[0].id, deps);
  await audit(deps, userId, 'DELETE', botUserId, 'remove-bot', {});
}

// Bot fora do ar não está presente nos servidores; ao voltar, ele mesmo marca bot_present de novo.
const hideGuilds = (id: unknown, deps: HostedDeps) =>
  deps.sql`UPDATE bot_guilds SET bot_present = false WHERE bot_instance_id = ${id}`;
