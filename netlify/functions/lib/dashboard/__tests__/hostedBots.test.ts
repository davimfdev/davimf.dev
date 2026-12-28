import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decryptToken } from '../crypto';
import { removeHostedBot, saveHostedBot, setHostedBotEnabled } from '../hostedBots';

const TOKEN = 'MTIz.abc.def-_1';
const INTENTS = (1 << 15) | (1 << 19);
const deps = (known: unknown[], app: { status?: number; flags?: number } = {}) => ({
  sql: vi.fn().mockResolvedValueOnce(known).mockResolvedValue([{ id: 'i1', enabled: known.length === 0, created: true }]),
  audit: vi.fn(),
  fetchImpl: vi.fn().mockResolvedValue(new Response(
    JSON.stringify({ id: '1', name: 'App', flags: app.flags ?? INTENTS, bot: { id: '123', username: 'AlfaBot' } }), { status: app.status ?? 200 })),
});

describe('hosted bots', () => {
  beforeEach(() => vi.stubEnv('BOT_TOKENS_KEY', Buffer.alloc(32, 7).toString('base64')));
  afterEach(() => vi.unstubAllEnvs());

  it('stores a new bot enabled, with the token encrypted and out of the audit', async () => {
    const d = deps([]);
    await expect(saveHostedBot('davi', ` ${TOKEN} `, 'Alfa', d)).resolves.toMatchObject({ botUserId: '123', enabled: true });
    const values = d.sql.mock.calls[1].slice(1);
    expect(values).not.toContain(TOKEN);
    expect(decryptToken(values[3] as string, 'BOT_TOKENS_KEY')).toBe(TOKEN);
    expect(values[4]).toBe(true);
    expect(JSON.stringify(d.audit.mock.calls)).not.toContain(TOKEN);
  });

  it('keeps the identity of a bot that already ran and leaves it suspended', async () => {
    const d = deps([{ id: 'antigo' }]);
    await saveHostedBot('davi', TOKEN, 'Alfa', d);
    expect(d.sql.mock.calls[1][1]).toBe('antigo');
    expect(d.sql.mock.calls[1][5]).toBe(false);
  });

  it.each([
    ['refused token', { status: 401 }, 'INVALID_TOKEN'],
    ['missing intents', { flags: 1 << 15 }, 'INTENTS_DISABLED'],
    ['Discord down', { status: 503 }, 'DISCORD_UNAVAILABLE'],
  ])('rejects a %s before touching the database', async (_name, app, code) => {
    const d = deps([], app);
    await expect(saveHostedBot('davi', TOKEN, 'Alfa', d)).rejects.toMatchObject({ code });
    expect(d.sql).not.toHaveBeenCalled();
  });

  it('reports an unknown bot on suspend and remove', async () => {
    const d = { ...deps([]), sql: vi.fn().mockResolvedValue([]) };
    await expect(setHostedBotEnabled('davi', '1', false, d)).rejects.toMatchObject({ status: 404 });
    await expect(removeHostedBot('davi', '1', d)).rejects.toMatchObject({ status: 404 });
    expect(d.audit).not.toHaveBeenCalled();
  });
});
