import { requestHash } from '../../elf/lib/idempotency';
import { botSql, type DashboardSql } from '../botDb';
import { ActionError, readAction } from '../dashboard/actions';
import { apiEnabled } from './catalog';
import { parseKey, secretMatches } from './keys';
import { openApiDocument } from './openapi';
import { matchRoute } from './routes';

const MAX_BODY = 16 * 1024;
/** Depois disto, um pedido que o bot pegou e não respondeu não vai mais responder. */
const LOST_AFTER_MS = 2 * 60_000;
const CANCELLED = 'cancelled';

class Refusal extends Error {
  constructor(public status: number, public code: string, message: string, public headers: Record<string, string> = {}, public details?: unknown) { super(message); }
}

type Answer = { status: number; body: unknown };
type Key = {
  key_id: string; secret_hash: string; alive: boolean; integration_id: string; guild_id: string; scopes: string[];
  rate_per_minute: number; daily_quota: number; disabled_modules: string[] | null;
};
type StoredRequest = { id: string; key_id: string; action_id: string; request_hash: string; http_status: number | null; response: string | null; age_ms: number };

const errorBody = (code: string, message: string, details?: unknown) => ({ error: { code, message, ...(details ? { details } : {}) } });

function respond({ status, body }: Answer, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });
}

/** A API externa: autentica, limita e põe o pedido na fila do bot, que confere tudo de novo antes de agir. */
export async function handleApi(req: Request, sql: DashboardSql = botSql, holdMs = 7000): Promise<Response> {
  if (!apiEnabled()) return respond({ status: 404, body: errorBody('not_found', 'Not found.') });
  const limits: Record<string, string> = {};
  try {
    return await handle(req, sql, holdMs, limits);
  } catch (error) {
    if (error instanceof Refusal) {
      return respond({ status: error.status, body: errorBody(error.code, error.message, error.details) }, { ...limits, ...error.headers });
    }
    console.error('api-v1 failed', error);
    return respond({ status: 500, body: errorBody('internal_error', 'Erro interno. Nas escritas, repita com a mesma Idempotency-Key.') }, limits);
  }
}

async function handle(req: Request, sql: DashboardSql, holdMs: number, limits: Record<string, string>): Promise<Response> {
  const started = Date.now();
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api\/v1/, '').replace(/\/$/, '');
  if (path === '/openapi.json' && req.method === 'GET') return respond({ status: 200, body: openApiDocument() });

  const key = await authenticate(req, sql);
  await spend(key, sql, limits);

  const matched = matchRoute(req.method, path);
  if (matched === 'not_found') throw new Refusal(404, 'not_found', 'Este endereço não existe.');
  if (matched === 'wrong_method') throw new Refusal(405, 'method_not_allowed', 'Método não aceito neste endereço.');
  const { route } = matched;
  if (!key.scopes.includes(route.scope)) throw new Refusal(403, 'missing_scope', `Falta o escopo ${route.scope}.`);
  if (route.module && isOff(key, route.module)) throw new Refusal(409, 'module_disabled', `O módulo ${route.module} está desligado neste servidor.`);

  const params = { ...matched.params, ...validate(route.query, Object.fromEntries(url.searchParams)), ...(await readBody(req, route.body)) };
  const write = route.method !== 'GET';
  const idempotencyKey = write ? req.headers.get('idempotency-key') ?? '' : null;
  if (idempotencyKey !== null && !/^[\x21-\x7e]{8,100}$/.test(idempotencyKey)) {
    throw new Refusal(400, 'idempotency_key_required', 'Envie o cabeçalho Idempotency-Key com um valor único por operação, de 8 a 100 caracteres.');
  }
  const hash = requestHash({ op: route.op, params });

  if (idempotencyKey) {
    await sql`UPDATE integration_requests SET idempotency_key = NULL, response = NULL
      WHERE integration_id = ${key.integration_id} AND idempotency_key = ${idempotencyKey} AND created_at < now() - interval '24 hours'`;
  }
  // Uma instrução só: ou o pedido e a linha na fila existem, ou nenhum. A linha perdedora de um envio duplo não entra na fila.
  const payload = { op: route.op, keyId: key.key_id, params: JSON.stringify(params) };
  const [created] = await sql`
    WITH action AS MATERIALIZED (SELECT nextval(pg_get_serial_sequence('dashboard_actions', 'id')) AS id),
    claimed AS (
      INSERT INTO integration_requests (integration_id, key_id, operation, path, idempotency_key, request_hash, action_id)
      SELECT ${key.integration_id}, ${key.key_id}, ${route.op}, ${path}, ${idempotencyKey}, ${hash}, action.id FROM action
      ON CONFLICT (integration_id, idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING RETURNING id, action_id
    ), queued AS (
      INSERT INTO dashboard_actions (id, guild_id, user_id, kind, payload)
      SELECT action_id, ${key.guild_id}, ${`api:${key.key_id}`}, 'api', ${payload}::jsonb FROM claimed RETURNING id
    ) SELECT id, action_id FROM claimed`;

  let request: StoredRequest;
  const replay = !created;
  if (created) {
    request = { id: String(created.id), key_id: key.key_id, action_id: String(created.action_id), request_hash: hash, http_status: null, response: null, age_ms: 0 };
  } else {
    [request] = await sql`SELECT id, key_id, action_id, request_hash, http_status, response, (extract(epoch FROM now() - created_at) * 1000)::float8 AS age_ms
      FROM integration_requests WHERE integration_id = ${key.integration_id} AND idempotency_key = ${idempotencyKey}` as unknown as StoredRequest[];
    if (!request) throw new Refusal(409, 'request_in_progress', 'A tentativa anterior acabou de ser cancelada. Repita agora.', { 'Retry-After': '1' });
    if (request.request_hash !== hash) throw new Refusal(422, 'idempotency_mismatch', 'Esta Idempotency-Key já foi usada em outro pedido.');
  }
  const answer = request.http_status !== null && request.response !== null
    ? { status: request.http_status, body: JSON.parse(request.response) }
    : await waitForBot(key, request, write, sql, holdMs, started);
  return respond(answer, { ...limits, ...(replay ? { 'Idempotency-Replayed': 'true' } : {}) });
}

async function authenticate(req: Request, sql: DashboardSql): Promise<Key> {
  const invalid = () => new Refusal(401, 'invalid_key', 'Chave ausente, inválida, vencida ou revogada.', { 'WWW-Authenticate': 'Bearer' });
  const sent = parseKey(req.headers.get('authorization'));
  if (!sent) throw invalid();
  const [key] = await sql`SELECT k.id AS key_id, k.secret_hash, i.id AS integration_id, i.guild_id, i.scopes, i.rate_per_minute, i.daily_quota, g.disabled_modules,
      (i.enabled AND k.revoked_at IS NULL AND (k.expires_at IS NULL OR k.expires_at > now())) AS alive
    FROM integration_keys k JOIN integrations i ON i.id = k.integration_id LEFT JOIN guild_config g ON g.guild_id = i.guild_id
    WHERE k.id = ${sent.id}` as unknown as Key[];
  if (!key || !secretMatches(sent.secret, key.secret_hash) || !key.alive) throw invalid();
  if (isOff(key, 'Integrations')) throw new Refusal(403, 'module_disabled', 'O módulo Integrações está desligado neste servidor.');
  await sql`UPDATE integration_keys SET last_used_at = now() WHERE id = ${key.key_id} AND (last_used_at IS NULL OR last_used_at < now() - interval '1 minute')`;
  return key;
}

/** Servidor sem configuração ainda tem todos os opcionais desligados. */
const isOff = (key: Key, module: string) => !key.disabled_modules || key.disabled_modules.includes(module);

/**
 * Gasta um pedido do minuto e um do dia. O que é recusado aqui não conta e não vai para o histórico.
 * shortcut: janela fixa, então dá para gastar dois minutos na virada; trocar por janela deslizante se isso pesar no bot.
 */
async function spend(key: Key, sql: DashboardSql, limits: Record<string, string>): Promise<void> {
  const now = Date.now();
  const [minute] = await sql`INSERT INTO integration_usage AS u (integration_id, period, bucket, requests)
    VALUES (${key.integration_id}, 'minute', date_trunc('minute', now()), 1)
    ON CONFLICT (integration_id, period, bucket) DO UPDATE SET requests = u.requests + 1 WHERE u.requests < ${key.rate_per_minute} RETURNING requests`;
  const wait = String(Math.ceil((60_000 - (now % 60_000)) / 1000));
  Object.assign(limits, {
    'X-RateLimit-Limit': String(key.rate_per_minute), 'X-RateLimit-Reset': wait,
    'X-RateLimit-Remaining': String(minute ? Math.max(0, key.rate_per_minute - Number(minute.requests)) : 0),
  });
  if (!minute) throw new Refusal(429, 'rate_limited', 'Pedidos demais neste minuto.', { 'Retry-After': wait });
  const [day] = await sql`INSERT INTO integration_usage AS u (integration_id, period, bucket, requests)
    VALUES (${key.integration_id}, 'day', date_trunc('day', now(), 'UTC'), 1)
    ON CONFLICT (integration_id, period, bucket) DO UPDATE SET requests = u.requests + 1 WHERE u.requests < ${key.daily_quota} RETURNING requests`;
  if (!day) throw new Refusal(429, 'quota_exceeded', 'A cota de hoje acabou. Ela volta à meia-noite (UTC).', { 'Retry-After': String(Math.ceil((86_400_000 - (now % 86_400_000)) / 1000)) });
}

function validate(schema: { safeParse: (value: unknown) => { success: boolean; data?: unknown; error?: { issues: { path: PropertyKey[]; message: string }[] } } } | undefined, value: Record<string, unknown>): Record<string, unknown> {
  if (!schema) {
    if (Object.keys(value).length) throw new Refusal(400, 'invalid_request', 'Este endereço não aceita estes campos.');
    return {};
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new Refusal(400, 'invalid_request', 'Há campos inválidos.', {}, parsed.error?.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })));
  }
  return parsed.data as Record<string, unknown>;
}

async function readBody(req: Request, schema: Parameters<typeof validate>[0]): Promise<Record<string, unknown>> {
  const raw = req.method === 'GET' ? '' : await req.text();
  if (Buffer.byteLength(raw) > MAX_BODY) throw new Refusal(413, 'body_too_large', 'O corpo passa de 16 KB.');
  let body: unknown = {};
  try {
    if (raw) body = JSON.parse(raw);
  } catch {
    throw new Refusal(400, 'invalid_json', 'O corpo não é um JSON válido.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Refusal(400, 'invalid_json', 'O corpo precisa ser um objeto JSON.');
  return validate(schema, body as Record<string, unknown>);
}

async function waitForBot(key: Key, request: StoredRequest, write: boolean, sql: DashboardSql, holdMs: number, started: number): Promise<Answer> {
  // Quem repete com outra chave da mesma integração (rotação) acompanha o pedido da chave antiga.
  const owner = { guildId: key.guild_id, userId: `api:${request.key_id}` };
  const read = async (hold: number) => {
    try {
      return await readAction(owner, request.action_id, sql, hold);
    } catch (error) {
      if (error instanceof ActionError) return null; // a fila já foi limpa
      throw error;
    }
  };
  const finish = async (answer: Answer): Promise<Answer> => {
    const code = (answer.body as { error?: { code?: string } })?.error?.code ?? null;
    await sql`UPDATE integration_requests SET http_status = ${answer.status}, error_code = ${code}, duration_ms = ${Date.now() - started},
      response = ${write ? JSON.stringify(answer.body) : null} WHERE id = ${request.id}`;
    return answer;
  };

  let action = await read(holdMs);
  if (action && !settled(action.status)) {
    // Ainda na fila: cancelar garante que o bot não vai executar depois de respondermos que não.
    await sql`UPDATE dashboard_actions SET status = 'failed', result = ${CANCELLED} WHERE id = ${request.action_id} AND status = 'pending'`;
    action = await read(0); // cancelado, ou terminou agora, ou o bot está no meio
  }
  if (action?.status === 'failed' && action.result === CANCELLED) {
    // Solta a Idempotency-Key: nada aconteceu, então repetir com ela deve executar.
    await sql`UPDATE integration_requests SET http_status = 503, error_code = 'bot_unavailable', duration_ms = ${Date.now() - started}, idempotency_key = NULL WHERE id = ${request.id}`;
    throw new Refusal(503, 'bot_unavailable', 'O bot não respondeu e nada foi feito. Pode repetir.', { 'Retry-After': '10' });
  }
  if (action && settled(action.status)) return finish(botAnswer(action));
  if (action && request.age_ms < LOST_AFTER_MS && write) {
    throw new Refusal(409, 'request_in_progress', 'O bot ainda está executando. Repita com a mesma Idempotency-Key para receber o resultado.', { 'Retry-After': '5' });
  }
  return finish(write
    ? { status: 500, body: errorBody('outcome_unknown', 'O bot parou no meio. Confira se a operação aconteceu antes de repetir com outra Idempotency-Key.') }
    : { status: 504, body: errorBody('bot_timeout', 'O bot demorou demais. Tente de novo.') });
}

const settled = (status: unknown) => status === 'done' || status === 'failed';

function botAnswer(action: { status: unknown; result: unknown }): Answer {
  try {
    const answer = JSON.parse(String(action.result)) as Answer;
    if (action.status === 'done' && Number.isInteger(answer.status)) return answer;
  } catch { /* um bot antigo responde uma frase */ }
  return { status: 502, body: errorBody('bot_error', 'O bot deste servidor não conseguiu atender. Ele pode estar desatualizado.') };
}
