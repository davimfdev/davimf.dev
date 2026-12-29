import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encryptToken } from '../crypto';
import { manageHostedBot, readHostedBot } from '../hostedBotManage';

const TOKEN = 'MTIz.abc.def-_1';
const GUILD = '123456789012345678';
const PNG = 'data:image/png;base64,iVBORw0KGgo=';

/** `replies` responde por "MÉTODO /caminho"; o resto devolve {}. */
const setup = (replies: Record<string, [number, unknown]> = {}, enabled = true) => {
  const calls: Array<{ key: string; body: unknown }> = [];
  const sql = vi.fn(async (strings: TemplateStringsArray) => {
    const query = strings.join('?');
    if (query.includes('token_enc')) return [{ id: 'i1', client_name: 'Alfa', enabled, token_enc: encryptToken(TOKEN, 'BOT_TOKENS_KEY') }];
    return query.includes('SELECT guild_id') ? [{ guild_id: GUILD }] : [];
  });
  const fetchImpl = vi.fn(async (url: string, init: RequestInit) => {
    const key = `${init.method} ${new URL(url).pathname.replace('/api/v10', '')}`;
    calls.push({ key, body: init.body && JSON.parse(String(init.body)) });
    const [status, body] = replies[key] ?? [200, {}];
    return new Response(status === 204 ? null : JSON.stringify(body), { status });
  });
  return { calls, sql, audit: vi.fn(), fetchImpl: fetchImpl as unknown as typeof fetch };
};
const manage = (deps: ReturnType<typeof setup>, input: Record<string, unknown>) => manageHostedBot('davi', { botUserId: '1', ...input }, deps);

describe('managing a hosted bot', () => {
  beforeEach(() => vi.stubEnv('BOT_TOKENS_KEY', Buffer.alloc(32, 7).toString('base64')));
  afterEach(() => vi.unstubAllEnvs());

  it('reads profile and servers without ever returning the token', async () => {
    const deps = setup({
      'GET /applications/@me': [200, { id: '99', description: 'Oi', bot_public: false }],
      'GET /users/@me': [200, { username: 'AlfaBot', avatar: 'a1' }],
      'GET /users/@me/guilds': [200, [{ id: '5', name: 'Zeta', icon: null, permissions: '0' }, { id: GUILD, name: 'Cidade', icon: null, permissions: '8' }]],
    });
    const result = await readHostedBot('1', deps);
    expect(result).toMatchObject({ isPublic: false, profile: { username: 'AlfaBot', description: 'Oi', tags: [] }, presence: { status: 'online' } });
    expect(result.inviteUrl).toContain('client_id=99');
    expect(result.guilds).toMatchObject([{ name: 'Cidade', admin: true, configurable: true }, { name: 'Zeta', admin: false, configurable: false }]);
    expect(JSON.stringify(result)).not.toMatch(/MTIz|token/);
  });

  it('sends only the changed fields and keeps the image out of the audit', async () => {
    const deps = setup();
    await manage(deps, { action: 'profile', username: ' Novo ', avatar: PNG, banner: null });
    expect(deps.calls).toEqual([{ key: 'PATCH /users/@me', body: { username: 'Novo', avatar: PNG, banner: null } }]);
    expect(JSON.stringify(deps.audit.mock.calls)).not.toContain('base64');
  });

  it.each([
    ['short name', { action: 'profile', username: 'a' }],
    ['image from a link', { action: 'profile', avatar: 'https://x.dev/a.png' }],
    ['svg', { action: 'profile', banner: 'data:image/svg+xml;base64,AAAA' }],
    ['six tags', { action: 'profile', tags: ['a', 'b', 'c', 'd', 'e', 'f'] }],
    ['path in the server id', { action: 'leave', guildId: '../../x' }],
    ['unknown status', { action: 'presence', status: 'x', activities: [] }],
    ['unknown activity', { action: 'presence', status: 'online', activities: [{ type: 'x', text: 'a', active: true, seconds: 30 }] }],
    ['empty activity', { action: 'presence', status: 'online', activities: [{ type: 'custom', text: ' ', active: true, seconds: 30 }] }],
    ['activity changing too fast', { action: 'presence', status: 'online', activities: [{ type: 'custom', text: 'a', active: true, seconds: 5 }] }],
    ['unknown action', { action: 'explode' }],
  ])('rejects %s before calling Discord', async (_name, input) => {
    const deps = setup();
    await expect(manage(deps, input)).rejects.toMatchObject({ status: 422 });
    expect(deps.fetchImpl).not.toHaveBeenCalled();
    expect(deps.audit).not.toHaveBeenCalled();
  });

  it('explains the reason Discord nests inside the answer', async () => {
    const deps = setup({ 'PATCH /users/@me': [400, { message: 'Invalid Form Body', errors: { username: { _errors: [{ code: 'USERNAME_RATE_LIMIT', message: 'x' }] } } }] });
    await expect(manage(deps, { action: 'profile', username: 'Novo' })).rejects.toThrow(/2 por hora/);
    expect(deps.audit).not.toHaveBeenCalled();
  });

  it('marks the server absent only after Discord accepted the leave', async () => {
    const refused = setup({ [`DELETE /users/@me/guilds/${GUILD}`]: [404, { message: 'Unknown Guild' }] });
    await expect(manage(refused, { action: 'leave', guildId: GUILD })).rejects.toThrow('Unknown Guild');
    expect(refused.sql).toHaveBeenCalledTimes(1);
    const ok = setup({ [`DELETE /users/@me/guilds/${GUILD}`]: [204, null] });
    await manage(ok, { action: 'leave', guildId: GUILD });
    expect(ok.sql).toHaveBeenCalledTimes(2);
    expect(ok.audit).toHaveBeenCalledOnce();
  });

  it('does not restart a suspended bot', async () => {
    await expect(manage(setup({}, false), { action: 'restart' })).rejects.toMatchObject({ status: 422 });
  });
});
