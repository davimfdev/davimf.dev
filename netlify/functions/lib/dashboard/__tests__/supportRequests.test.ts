import { describe, expect, it, vi } from 'vitest';
import { createSupportRequest, readSupportRequest } from '../supportRequests';
import type { GuildAccess } from '../types';

const support: GuildAccess = {
  ok: true, userId: 'davi', guildId: 'g1', accessLevel: 'support', accessVia: 'support',
  canManageAccess: true, roleDelegationAvailable: true,
};
const deps = () => ({ sql: vi.fn().mockResolvedValue([{ id: '7' }]), audit: vi.fn() });

describe('support requests', () => {
  it.each(['owner', 'delegate'] as const)('rejects %s without touching the database', async (accessLevel) => {
    const d = deps();
    const access = { ...support, accessLevel } as GuildAccess;
    await expect(createSupportRequest(access, 'access', d)).rejects.toMatchObject({ status: 403 });
    await expect(readSupportRequest(access, '7', d.sql)).rejects.toMatchObject({ status: 403 });
    expect(d.sql).not.toHaveBeenCalled();
  });

  it('creates the request for the logged user and audits it', async () => {
    const d = deps();
    await expect(createSupportRequest(support, 'access', d)).resolves.toEqual({ id: '7' });
    expect(d.sql.mock.calls[0].slice(1)).toEqual(['g1', 'davi', 'access']);
    expect(d.audit).toHaveBeenCalledWith(expect.objectContaining({ operation: 'support-access', targetGuildId: 'g1' }));
    await expect(createSupportRequest(support, 'ban', d)).rejects.toMatchObject({ status: 422 });
  });
});
