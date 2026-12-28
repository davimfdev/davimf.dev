import { describe, expect, it } from 'vitest';
import { buildGuildInfo } from '../guildInfo';
import type { GuildAccess } from '../types';

const support = { ok: true, userId: 'u', guildId: 'g1', accessLevel: 'support', accessVia: 'support', canManageAccess: true, roleDelegationAvailable: true } as GuildAccess;
const bot = {
  online: true, bot_name: 'Principal', client_name: 'Cliente', version: '2026-12-28T20:00:00Z', latest_version: '2026-12-28T20:00:00Z',
  info: { ownerName: 'dono', accessNames: { 1: 'ana', 2: null } },
};
const delegated = { users: ['1', '2'], roles: ['r1', 'apagado'] };
const roles = [{ role_id: 'r1', name: 'Staff' }];

describe('guild info', () => {
  it('flags bots older than the newest build, or that never published one', () => {
    expect(buildGuildInfo(support, bot, delegated, roles).build?.outdated).toBe(false);
    expect(buildGuildInfo(support, { ...bot, latest_version: '2026-12-29T00:00:00Z' }, delegated, roles).build?.outdated).toBe(true);
    expect(buildGuildInfo(support, { ...bot, version: null, info: {} }, {}, []).build?.outdated).toBe(true);
  });

  it('shows who has access by name, falling back to the id', () => {
    expect(buildGuildInfo(support, bot, delegated, roles).access).toEqual({ users: ['ana', '2'], roles: ['Staff', 'apagado'] });
  });

  it('hides the build from customers and the access list from delegates', () => {
    const owner = buildGuildInfo({ ...support, accessLevel: 'owner' } as GuildAccess, bot, delegated, roles);
    expect(owner).not.toHaveProperty('build');
    expect(owner).toHaveProperty('access');
    const delegate = buildGuildInfo({ ...support, accessLevel: 'delegate', canManageAccess: false } as GuildAccess, bot, delegated, roles);
    expect(delegate).not.toHaveProperty('access');
    expect(JSON.stringify(delegate)).not.toMatch(/ana|Cliente|2026-12-28/);
  });
});
