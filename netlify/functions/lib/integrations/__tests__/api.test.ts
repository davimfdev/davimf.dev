import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleApi } from '../gateway';
import { newKey, parseKey, secretMatches } from '../keys';
import { BODY_EXAMPLES, openApiDocument } from '../openapi';
import { EVENTS, SCOPES } from '../catalog';
import { API_PATHS, matchRoute, ROUTES } from '../routes';

const ID = '123456789012345678';
const created = newKey();
const url = (path: string) => `https://davimf.dev/api/v1${path}`;

type Row = Record<string, unknown>;
/** Responde pela primeira tabela que a query cita; guarda o que entrou na fila do bot. */
function fakeSql(key: Row | null = {}, answer: Row = { status: 200, body: { ok: true } }, limits: { minute?: Row[]; day?: Row[] } = {}) {
  const queued: { user: unknown; payload: Row }[] = [];
  const sql = vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]): Promise<Row[]> => {
    const text = strings.join('?');
    if (text.includes('FROM integration_keys')) {
      return key ? [{
        key_id: created.id, secret_hash: created.secretHash, alive: true, integration_id: 'i1', guild_id: 'g1', scopes: Object.keys(SCOPES),
        rate_per_minute: 60, daily_quota: 5000, disabled_modules: [], ...key,
      }] : [];
    }
    if (text.includes("'minute'")) return limits.minute ?? [{ requests: 1 }];
    if (text.includes("'day'")) return limits.day ?? [{ requests: 1 }];
    if (text.includes('WITH action')) {
      queued.push({ user: values.find((value) => String(value).startsWith('api:')), payload: values.at(-1) as Row });
      return [{ id: '1', action_id: '9' }];
    }
    if (text.startsWith('SELECT status, result')) return [{ status: 'done', result: JSON.stringify(answer) }];
    return [];
  });
  return { sql, queued };
}

function call(path: string, init: { method?: string; body?: unknown; key?: string; headers?: Record<string, string> } = {}, fake = fakeSql()) {
  const method = init.method ?? 'GET';
  return handleApi(new Request(url(path), {
    method,
    headers: { Authorization: `Bearer ${init.key ?? created.key}`, ...(method === 'GET' ? {} : { 'Idempotency-Key': 'teste-123' }), ...init.headers },
    body: init.body === undefined ? undefined : typeof init.body === 'string' ? init.body : JSON.stringify(init.body),
  }), fake.sql, 0);
}
const code = async (response: Response) => [response.status, (await response.json()).error?.code];
const example = (path: string) => path.replace('{user_id}', ID).replace('{role_id}', ID).replace(/\{\w+\}/, 'abc');

beforeEach(() => vi.stubEnv('INTEGRATIONS_API_ENABLED', 'true'));
afterEach(() => vi.unstubAllEnvs());

describe('chaves', () => {
  it('guardam só o hash e conferem o segredo', () => {
    const { id, key, secretHash } = newKey();
    const sent = parseKey(`Bearer ${key}`);
    expect(sent?.id).toBe(id);
    expect(secretHash).not.toContain(sent!.secret);
    expect(secretMatches(sent!.secret, secretHash)).toBe(true);
    expect(secretMatches(newKey().key.slice(-43), secretHash)).toBe(false);
    for (const bad of [null, '', key, 'Bearer x', `Basic ${key}`, `Bearer ${key}x`]) expect(parseKey(bad)).toBeNull();
  });
});

describe('autorização', () => {
  it('não existe enquanto a variável não estiver ligada', async () => {
    vi.stubEnv('INTEGRATIONS_API_ENABLED', '');
    const fake = fakeSql();
    expect((await call('/guild', {}, fake)).status).toBe(404);
    expect((await call('/openapi.json', {}, fake)).status).toBe(404);
    expect(fake.sql).not.toHaveBeenCalled();
  });

  it('recusa chave errada, morta ou de servidor com o módulo desligado', async () => {
    expect(await code(await call('/guild', { key: 'x' }))).toEqual([401, 'invalid_key']);
    expect(await code(await call('/guild', {}, fakeSql(null)))).toEqual([401, 'invalid_key']);
    expect(await code(await call('/guild', {}, fakeSql({ alive: false })))).toEqual([401, 'invalid_key']);
    expect(await code(await call('/guild', {}, fakeSql({ secret_hash: newKey().secretHash })))).toEqual([401, 'invalid_key']);
    expect(await code(await call('/guild', {}, fakeSql({ disabled_modules: ['Integrations'] })))).toEqual([403, 'module_disabled']);
    expect(await code(await call('/guild', {}, fakeSql({ disabled_modules: null })))).toEqual([403, 'module_disabled']);
  });

  it.each(ROUTES.map((route) => [route.op, route] as const))('%s exige o próprio escopo e módulo, e chega ao bot com eles', async (_op, route) => {
    const path = example(route.path) + (route.op === 'members.search' ? '?query=ana' : '');
    const init = { method: route.method, body: BODY_EXAMPLES[route.op] };
    const noScope = fakeSql({ scopes: Object.keys(SCOPES).filter((scope) => scope !== route.scope) });
    expect(await code(await call(path, init, noScope))).toEqual([403, 'missing_scope']);
    expect(noScope.queued).toEqual([]);
    if (route.module) {
      const off = fakeSql({ disabled_modules: route.module === 'Tickets' ? ['Tickets', 'Sales'] : [route.module] }); // Vendas ligada mantém Tickets
      expect(await code(await call(path, init, off))).toEqual([409, 'module_disabled']);
      expect(off.queued).toEqual([]);
    }
    const good = fakeSql();
    expect((await call(path, init, good)).status).toBe(200);
    expect(good.queued[0].user).toBe(`api:${created.id}`);
    expect(good.queued[0].payload).toMatchObject({ op: route.op, keyId: created.id });
    expect(JSON.parse(String(good.queued[0].payload.params))).toMatchObject(route.body ? BODY_EXAMPLES[route.op] : {});
  });

  it('limita por minuto e por dia sem chegar ao bot', async () => {
    const minute = fakeSql({}, undefined, { minute: [] });
    const response = await call('/guild', {}, minute);
    expect(Number(response.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(response.headers.get('X-RateLimit-Remaining')).toBe('0');
    expect(await code(response)).toEqual([429, 'rate_limited']);
    expect(await code(await call('/guild', {}, fakeSql({}, undefined, { day: [] })))).toEqual([429, 'quota_exceeded']);
    expect(minute.queued).toEqual([]);
  });
});

describe('entrada', () => {
  it('recusa o que não está no schema', async () => {
    const fake = fakeSql();
    const post = (path: string, body: unknown, headers = {}) => call(path, { method: 'POST', body, headers }, fake).then(code);
    expect(await post('/messages', { channel_id: ID, content: 'oi', embeds: [] })).toEqual([400, 'invalid_request']);
    expect(await post('/messages', { channel_id: '../1', content: 'oi' })).toEqual([400, 'invalid_request']);
    expect(await post('/messages', '{')).toEqual([400, 'invalid_json']);
    expect(await post('/messages', [])).toEqual([400, 'invalid_json']);
    expect(await post('/messages', { channel_id: ID, content: 'x'.repeat(17_000) })).toEqual([413, 'body_too_large']);
    for (const amount of [0, 1.5, '10', 1e12]) expect(await post(`/members/${ID}/balance`, { amount })).toEqual([400, 'invalid_request']);
    expect(await post(`/members/${ID}/xp`, { amount: 1 }, { 'Idempotency-Key': '' })).toEqual([400, 'idempotency_key_required']);
    expect(await code(await call('/members', {}, fake))).toEqual([400, 'invalid_request']); // listar todos não existe
    expect(await code(await call('/members?query=ana&limit=500', {}, fake))).toEqual([400, 'invalid_request']);
    expect(await code(await call('/guild?x=1', {}, fake))).toEqual([400, 'invalid_request']);
    expect(await code(await call('/guild', { method: 'DELETE' }, fake))).toEqual([405, 'method_not_allowed']);
    expect(await code(await call('/dashboard-actions', {}, fake))).toEqual([404, 'not_found']);
    expect(fake.queued).toEqual([]);
  });

  it('entende um bot antigo, que responde uma frase', async () => {
    const fake = fakeSql();
    const inner = fake.sql.getMockImplementation()!;
    fake.sql.mockImplementation(async (strings, ...values) => (strings[0].startsWith('SELECT status, result')
      ? [{ status: 'failed', result: 'Este bot ainda não conhece esse pedido.' }] : inner(strings, ...values)));
    expect(await code(await call('/guild', {}, fake))).toEqual([502, 'bot_error']);
  });
});

describe('documentação', () => {
  it('descreve todas as rotas, e o arquivo publicado está em dia', async () => {
    const doc = openApiDocument() as { paths: Record<string, Row>; webhooks: Row };
    expect(ROUTES.every((route) => doc.paths[route.path][route.method.toLowerCase()])).toBe(true);
    expect(Object.keys(doc.webhooks)).toEqual(Object.keys(EVENTS));
    await expect(`${JSON.stringify(doc, null, 2)}\n`).toMatchFileSnapshot('../../../../../docs/integrations/openapi.json');
  });

  it('usa exemplos que a própria API aceita', () => {
    for (const route of ROUTES.filter((candidate) => candidate.body)) expect(route.body!.safeParse(BODY_EXAMPLES[route.op]).success, route.op).toBe(true);
  });

  it('separa /tickets/categories de um ticket e registra cada caminho no Express', () => {
    expect(matchRoute('GET', '/tickets/categories')).toMatchObject({ route: { op: 'tickets.categories' } });
    expect(matchRoute('GET', '/tickets/abc')).toMatchObject({ route: { op: 'tickets.get' }, params: { ticket_id: 'abc' } });
    expect(API_PATHS).toContain('/api/v1/members/:user_id/roles/:role_id');
    expect(API_PATHS.some((path) => path.includes('*') || path.includes('{'))).toBe(false);
  });
});
