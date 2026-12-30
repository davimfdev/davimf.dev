import { describe, expect, it, vi } from 'vitest';
import { getVisibleGuilds } from '../guilds';

describe('dashboard guild listing', () => {
  it('lists every present bot guild for support without Discord membership lookup', async () => {
    const deps = {
      supportIds: new Set(['support']),
      listBotGuilds: vi.fn().mockResolvedValue([{ guildId: 'g1', name: 'One', botPresent: true }]),
      listDiscordGuilds: vi.fn().mockRejectedValue(new Error('must not run')),
      listDirectDelegations: vi.fn().mockResolvedValue([]),
    };
    const result = await getVisibleGuilds({ userId: 'support', accessToken: 't', scopes: [], expiresAt: new Date() }, deps);
    expect(result).toEqual([expect.objectContaining({ id: 'g1', accessLevel: 'support' })]);
    expect(deps.listDiscordGuilds).not.toHaveBeenCalled();
  });

  it('crosses Discord guilds with bot guilds for regular users', async () => {
    const result = await getVisibleGuilds({ userId: 'u1', accessToken: 't', scopes: ['guilds'], expiresAt: new Date() }, {
      supportIds: new Set(),
      listBotGuilds: vi.fn().mockResolvedValue([{ guildId: 'g1', name: 'One', botPresent: true }, { guildId: 'g2', name: 'Two', botPresent: true }]),
      listDiscordGuilds: vi.fn().mockResolvedValue([{ id: 'g1', name: 'One', owner: true }]),
      listDirectDelegations: vi.fn().mockResolvedValue(['g2']),
    });
    expect(result).toEqual([
      expect.objectContaining({ id: 'g1', accessLevel: 'owner' }),
      expect.objectContaining({ id: 'g2', accessLevel: 'delegate' }),
    ]);
  });

  it('gives sellers, VIPs and ticket agents only their own pages, without raising anyone else', async () => {
    const bots = ['g1', 'g2', 'g3', 'g4'].map((guildId) => ({ guildId, name: guildId, botPresent: true }));
    const listSellerGuilds = vi.fn().mockResolvedValue(['g2']);
    const listVipGuilds = vi.fn().mockResolvedValue(['g2', 'g3']);
    const listAgentGuilds = vi.fn().mockResolvedValue(['g3']);
    const result = await getVisibleGuilds({ userId: 'u1', accessToken: 't', scopes: [], expiresAt: new Date() }, {
      supportIds: new Set(),
      listBotGuilds: vi.fn().mockResolvedValue(bots),
      listDiscordGuilds: vi.fn().mockResolvedValue([{ id: 'g1', name: 'g1', owner: true }, { id: 'g2', name: 'g2' }, { id: 'g3', name: 'g3' }]),
      listDirectDelegations: vi.fn().mockResolvedValue([]),
      listSellerGuilds,
      listVipGuilds,
      listAgentGuilds,
    });
    expect(listSellerGuilds.mock.calls[0][1]).toEqual(['g2', 'g3']);
    expect(listAgentGuilds.mock.calls[0][1]).toEqual(['g2', 'g3']);
    expect(listVipGuilds).toHaveBeenCalledWith('u1', ['g2', 'g3']);
    expect(result.map(({ id, accessLevel, pages }) => [id, accessLevel, pages])).toEqual([['g1', 'owner', undefined], ['g2', 'member', ['pix', 'my-vip']], ['g3', 'member', ['my-vip', 'helpdesk']]]);
  });
});
