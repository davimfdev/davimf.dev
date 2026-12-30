import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DashboardSql } from '../../botDb';
import { decryptToken } from '../../dashboard/crypto';
import { changeIntegrations, integrationHistory, isPublicHttps, listIntegrations } from '../../dashboard/integrations';
import type { GuildAccess } from '../../dashboard/types';
import { SCOPES } from '../catalog';
import { handleApi } from '../gateway';

/** Um Postgres descartável com o schema do bot aplicado (o IntegrationRepositoryTest do bot aplica). */
const DATABASE = process.env.BASEBOT_TEST_POSTGRES;
const GUILD = '100000000000000001';
const OTHER = '100000000000000002';
const ID = '123456789012345678';
const owner: GuildAccess = { ok: true, userId: 'u', guildId: GUILD, accessLevel: 'owner', accessVia: 'owner', canManageAccess: true, roleDelegationAvailable: true };

it('só aceita webhook em https público', () => {
  for (const good of ['https://example.com/hook', 'https://n8n.example.com/webhook/abc?x=1']) expect(isPublicHttps(good), good).toBe(true);
  for (const bad of ['http://example.com', 'https://example.com:8443', 'https://u:p@example.com', 'https://127.0.0.1', 'https://0x7f.1', 'https://2130706433',
    'https://[::1]', 'https://localhost', 'https://db.internal', 'https://x.local', 'https://postgres', 'nada']) expect(isPublicHttps(bad), bad).toBe(false);
});

describe.skipIf(!DATABASE)('com o banco de verdade', () => {
  let client: ReturnType<typeof postgres>;
  let sql: DashboardSql;
  let integrationId: string;
  let key: string;
  const audit = vi.fn();
  const change = (action: string, input: unknown, access = owner) => changeIntegrations(access, action, input, { sql, audit });
  const settings = { name: 'FiveM', enabled: true, scopes: Object.keys(SCOPES), allowedRoleIds: [ID], allowedChannelIds: [], ratePerMinute: 60, dailyQuota: 5000 };

  beforeAll(() => {
    client = postgres(DATABASE!, { transform: { undefined: null } });
    sql = client as unknown as DashboardSql;
    vi.stubEnv('INTEGRATIONS_API_ENABLED', 'true');
    vi.stubEnv('BOT_TOKENS_KEY', Buffer.alloc(32, 7).toString('base64'));
  });
  afterAll(async () => {
    await clean();
    await client.end();
    vi.unstubAllEnvs();
  });
  const clean = async () => {
    await client`DELETE FROM integrations WHERE guild_id IN (${GUILD}, ${OTHER})`;
    await client`DELETE FROM guild_config WHERE guild_id IN (${GUILD}, ${OTHER})`;
    await client`DELETE FROM dashboard_actions WHERE guild_id IN (${GUILD}, ${OTHER})`;
  };
  beforeEach(async () => {
    await clean();
    await client`INSERT INTO guild_config (guild_id, disabled_modules) VALUES (${GUILD}, '[]'), (${OTHER}, '[]')`;
    integrationId = (await change('save', settings)).id!;
    key = (await change('key-create', { integrationId, expiresInDays: null })).key!;
    audit.mockClear();
  });

  const send = (idempotencyKey: string, amount = 5, holdMs = 1500, withKey = key) => handleApi(new Request(`https://x/api/v1/members/${ID}/balance`, {
    method: 'POST', headers: { Authorization: `Bearer ${withKey}`, 'Idempotency-Key': idempotencyKey }, body: JSON.stringify({ amount }),
  }), sql, holdMs);
  const get = (withKey: string) => handleApi(new Request('https://x/api/v1/guild', { headers: { Authorization: `Bearer ${withKey}` } }), sql, 0);
  const code = async (response: Response) => [response.status, (await response.json()).error?.code];

  /** Faz o papel do bot: pega e responde cada pedido uma vez. */
  async function bot(times: number) {
    let served = 0;
    for (let i = 0; i < 100 && served < times; i++) {
      const rows = await client`UPDATE dashboard_actions SET status = 'running' WHERE status = 'pending' AND guild_id = ${GUILD} RETURNING id, payload`;
      for (const row of rows) {
        served++;
        const { amount } = JSON.parse(row.payload.params);
        await client`UPDATE dashboard_actions SET status = 'done', result = ${JSON.stringify({ status: 200, body: { cash: amount, served } })} WHERE id = ${row.id}`;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return served;
  }
  const queued = async () => Number((await client`SELECT count(*) FROM dashboard_actions WHERE guild_id = ${GUILD}`)[0].count);

  it('executa uma vez só, mesmo com dez envios juntos, e repete a resposta', async () => {
    const [served, ...responses] = await Promise.all([bot(1), ...Array.from({ length: 10 }, () => send('pagamento-1'))]);
    expect(served).toBe(1);
    expect(responses.map((response) => response.status)).toEqual(Array(10).fill(200));
    expect(await queued()).toBe(1);
    const again = await send('pagamento-1');
    expect(again.headers.get('Idempotency-Replayed')).toBe('true');
    expect(await again.json()).toEqual({ cash: 5, served: 1 });
    expect(await code(await send('pagamento-1', 6))).toEqual([422, 'idempotency_mismatch']);
    expect(await queued()).toBe(1);
  });

  it('com o bot fora do ar cancela o pedido e solta a chave de idempotência', async () => {
    expect(await code(await send('fora-do-ar', 5, 0))).toEqual([503, 'bot_unavailable']);
    expect((await client`SELECT status FROM dashboard_actions WHERE guild_id = ${GUILD}`)[0].status).toBe('failed'); // o bot não pega mais
    const [, response] = await Promise.all([bot(1), send('fora-do-ar')]);
    expect(response.status).toBe(200);
  });

  it('não repete o que o bot já pegou: avisa que está em andamento e depois que não sabe', async () => {
    const waiting = send('no-meio-1', 5, 600);
    await vi.waitFor(async () => expect((await client`UPDATE dashboard_actions SET status = 'running' WHERE guild_id = ${GUILD} AND status = 'pending' RETURNING id`).length).toBe(1));
    expect(await code(await waiting)).toEqual([409, 'request_in_progress']);
    await client`UPDATE integration_requests SET created_at = now() - interval '3 minutes' WHERE integration_id = ${integrationId}`;
    expect(await code(await send('no-meio-1', 5, 0))).toEqual([500, 'outcome_unknown']);
    expect(await code(await send('no-meio-1', 5, 0))).toEqual([500, 'outcome_unknown']);
    expect(await queued()).toBe(1);
  });

  it('a chave trocada continua a idempotência da antiga, que morre na hora', async () => {
    await Promise.all([bot(1), send('rotacao-1')]);
    const [old] = (await listIntegrations(owner, sql)).integrations[0].keys;
    const next = (await change('key-rotate', { id: old.id, graceHours: 0 })).key!;
    expect(await code(await get(key))).toEqual([401, 'invalid_key']);
    const replay = await send('rotacao-1', 5, 0, next);
    expect([replay.status, replay.headers.get('Idempotency-Replayed')]).toEqual([200, 'true']);
    await change('key-revoke', { id: next.split('_')[1] });
    expect(await code(await get(next))).toEqual([401, 'invalid_key']);
  });

  it('respeita carência, vencimento e integração desligada', async () => {
    const id = key.split('_')[1];
    const next = (await change('key-rotate', { id, graceHours: 1 })).key!;
    for (const alive of [key, next]) expect((await get(alive)).status).toBe(503); // passou pela autenticação
    await client`UPDATE integration_keys SET expires_at = now() - interval '1 second' WHERE id = ${id}`;
    expect((await get(key)).status).toBe(401);
    await change('save', { ...settings, id: integrationId, enabled: false });
    expect((await get(next)).status).toBe(401);
    const { key: short } = await change('key-create', { integrationId, expiresInDays: 30 });
    const [row] = await client`SELECT round(extract(epoch FROM expires_at - now()) / 86400) AS days FROM integration_keys WHERE id = ${short!.split('_')[1]}`;
    expect(Number(row.days)).toBe(30);
  });

  it('para no limite do minuto e na cota do dia', async () => {
    await change('save', { ...settings, id: integrationId, ratePerMinute: 3 });
    const statuses = await Promise.all(Array.from({ length: 8 }, () => get(key).then((response) => response.status)));
    // Se o minuto virar no meio do teste, cabem até mais três.
    expect(statuses.filter((status) => status === 429).length).toBeGreaterThanOrEqual(2);
    await change('save', { ...settings, id: integrationId, dailyQuota: 1 });
    await client`DELETE FROM integration_usage WHERE integration_id = ${integrationId}`;
    expect((await get(key)).status).toBe(503);
    expect(await code(await get(key))).toEqual([429, 'quota_exceeded']);
  });

  it('um servidor não enxerga nem mexe no que é do outro', async () => {
    const stranger = { ...owner, guildId: OTHER };
    const hook = await change('webhook-save', { integrationId, url: 'https://example.com/h', events: ['member.joined'], enabled: true });
    const keyId = key.split('_')[1];
    const attempts: [string, unknown][] = [
      ['save', { ...settings, id: integrationId }], ['delete', { id: integrationId }], ['key-create', { integrationId, expiresInDays: null }],
      ['key-rotate', { id: keyId, graceHours: 0 }], ['key-revoke', { id: keyId }], ['webhook-secret', { id: hook.id }], ['webhook-delete', { id: hook.id }],
      ['webhook-save', { id: hook.id, integrationId, url: 'https://evil.com/', events: ['member.joined'], enabled: true }], ['webhook-test', { id: hook.id }],
    ];
    for (const [action, input] of attempts) await expect(change(action, input, stranger), action).rejects.toMatchObject({ name: 'Error' });
    await expect(integrationHistory(stranger, integrationId, sql)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await listIntegrations(stranger, sql)).integrations).toEqual([]);
    expect((await get(key)).status).toBe(503);
  });

  it('delegado não gerencia, e com o módulo desligado só dá para tirar acesso', async () => {
    const delegate: GuildAccess = { ...owner, accessLevel: 'delegate', canManageAccess: false };
    await expect(change('key-create', { integrationId, expiresInDays: null }, delegate)).rejects.toMatchObject({ code: 'INTEGRATIONS_FORBIDDEN' });
    await expect(listIntegrations(delegate, sql)).rejects.toMatchObject({ status: 403 });
    await client`UPDATE guild_config SET disabled_modules = '["Integrations"]' WHERE guild_id = ${GUILD}`;
    await expect(change('key-create', { integrationId, expiresInDays: null })).rejects.toMatchObject({ code: 'MODULE_DISABLED' });
    await change('key-revoke', { id: key.split('_')[1] });
  });

  it('webhook: segredo cifrado, teste, reenvio e histórico, sem segredo na auditoria', async () => {
    const hook = await change('webhook-save', { integrationId, url: 'https://example.com/h/token-na-url', events: ['member.joined'], enabled: true });
    const [row] = await client`SELECT secret_enc FROM integration_webhooks WHERE id = ${hook.id!}`;
    expect(row.secret_enc).not.toContain(hook.secret);
    expect(decryptToken(row.secret_enc, 'BOT_TOKENS_KEY')).toBe(hook.secret);
    await change('webhook-test', { id: hook.id });
    const history = await integrationHistory(owner, integrationId, sql);
    expect(history.deliveries).toMatchObject([{ eventType: 'ping', status: 'pending' }]);
    await expect(change('redeliver', { id: String(history.deliveries[0].id) })).rejects.toMatchObject({ code: 'ALREADY_PENDING' });
    await client`UPDATE integration_deliveries SET status = 'failed', attempts = 7`;
    await change('redeliver', { id: String(history.deliveries[0].id) });
    expect((await integrationHistory(owner, integrationId, sql)).deliveries).toMatchObject([{ status: 'pending', attempts: 0 }]);
    const { key: extra } = await change('key-create', { integrationId, expiresInDays: null });
    const log = JSON.stringify(audit.mock.calls);
    for (const secret of [hook.secret!, extra!, extra!.slice(-43), 'token-na-url']) expect(log).not.toContain(secret);
  });

  it('para no máximo de chaves e de integrações', async () => {
    for (let i = 0; i < 4; i++) await change('key-create', { integrationId, expiresInDays: null });
    await expect(change('key-create', { integrationId, expiresInDays: null })).rejects.toMatchObject({ code: 'LIMIT_REACHED' });
    for (let i = 0; i < 9; i++) await change('save', { ...settings, name: `n${i}` });
    await expect(change('save', settings)).rejects.toMatchObject({ code: 'LIMIT_REACHED' });
  });
});
