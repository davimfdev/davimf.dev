import { describe, expect, it, vi } from 'vitest';
import { updateDisabledModules } from '../modules';
import type { GuildAccess } from '../types';

const support: GuildAccess = {
  ok: true, userId: 'davi', guildId: 'g1', accessLevel: 'support', accessVia: 'support',
  canManageAccess: true, roleDelegationAvailable: true,
};
const deps = () => ({ sql: vi.fn().mockResolvedValue([{ disabled_modules: ['Facs'] }]), audit: vi.fn() });

describe('module switches', () => {
  it.each([
    { ...support, accessLevel: 'owner', accessVia: 'owner' },
    { ...support, accessLevel: 'delegate', accessVia: 'role' },
  ] as GuildAccess[])('rejects $accessLevel without touching the database', async (access) => {
    const d = deps();
    await expect(updateDisabledModules(access, ['Facs'], d)).rejects.toMatchObject({ status: 403 });
    expect(d.sql).not.toHaveBeenCalled();
  });

  it.each([[['Base']], [['Outro']], ['Facs'], [undefined]])('rejects %j', async (disabled) => {
    const d = deps();
    await expect(updateDisabledModules(support, disabled, d)).rejects.toMatchObject({ status: 422 });
    expect(d.sql).not.toHaveBeenCalled();
  });

  it('saves the list for support and audits before/after', async () => {
    const d = deps();
    await updateDisabledModules(support, ['Tickets', 'Sales', 'Tickets'], d);
    expect(d.sql.mock.calls[1]).toContainEqual(['Sales', 'Tickets']);
    expect(d.audit).toHaveBeenCalledWith(expect.objectContaining({
      result: 'success', changeSummary: { before: ['Facs'], after: ['Sales', 'Tickets'] },
    }));
  });
});
