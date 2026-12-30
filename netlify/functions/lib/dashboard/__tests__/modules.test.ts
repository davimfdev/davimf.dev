import { describe, expect, it, vi } from 'vitest';
import { disabledModulesOf, resolveDisabled, TOGGLEABLE_MODULES, updateDisabledModules } from '../modules';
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
    await expect(updateDisabledModules(access, ['Facs'], 'motivo', d)).rejects.toMatchObject({ status: 403 });
    expect(d.sql).not.toHaveBeenCalled();
  });

  it.each([[['Base']], [['Outro']], ['Facs'], [undefined]])('rejects %j', async (disabled) => {
    const d = deps();
    await expect(updateDisabledModules(support, disabled, 'motivo', d)).rejects.toMatchObject({ status: 422 });
    expect(d.sql).not.toHaveBeenCalled();
  });

  it('saves the list for support and audits before/after', async () => {
    const d = deps();
    await updateDisabledModules(support, ['Tickets', 'Sales', 'Tickets'], ' cliente pediu ', d);
    expect(d.sql.mock.calls[1]).toContainEqual(['Sales', 'Tickets']);
    expect(d.audit).toHaveBeenCalledWith(expect.objectContaining({
      result: 'success', changeSummary: { before: ['Facs'], after: ['Sales', 'Tickets'], reason: 'cliente pediu' },
    }));
  });

  it.each([[undefined], ['  '], ['ok']])('needs a reason, not %j', async (reason) => {
    const d = deps();
    await expect(updateDisabledModules(support, ['Facs'], reason, d)).rejects.toMatchObject({ code: 'REASON_REQUIRED' });
    expect(d.sql).not.toHaveBeenCalled();
  });

  it('refuses to change a guild that has a subscription', async () => {
    const d = { sql: vi.fn().mockResolvedValue([{ disabled_modules: [], subscription_status: 'active' }]), audit: vi.fn() };
    await expect(updateDisabledModules(support, ['Facs'], 'motivo', d)).rejects.toMatchObject({ status: 409 });
    expect(d.sql).toHaveBeenCalledTimes(1);
  });

  it('keeps Sales and Tickets together', () => {
    expect(resolveDisabled(['Tickets', 'Sales'], ['Tickets'])).toEqual([]); // ligou Vendas
    expect(resolveDisabled([], ['Tickets'])).toEqual(['Sales', 'Tickets']); // desligou Tickets
    expect(resolveDisabled([], ['Sales'])).toEqual(['Sales']);
    expect(disabledModulesOf(['Facs', 'Tickets'])).toEqual(['Facs']); // o bot atende tickets com Vendas ligada
    expect(disabledModulesOf(undefined)).toEqual(TOGGLEABLE_MODULES);
  });
});
