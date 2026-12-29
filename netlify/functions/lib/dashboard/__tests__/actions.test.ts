import { describe, expect, it, vi } from 'vitest';
import { createAction } from '../actions';
import type { GuildAccess } from '../types';

const access: GuildAccess = {
  ok: true, userId: 'u1', guildId: 'g1', accessLevel: 'delegate', accessVia: 'role',
  canManageAccess: false, roleDelegationAvailable: true,
};
const channel = { channel_id: '123456', type: 'TEXT', bot_can_view: true, bot_can_send: true };
const deps = (rows: unknown[]) => ({ sql: vi.fn().mockResolvedValueOnce(rows).mockResolvedValue([{ id: '7' }]), audit: vi.fn() });

describe('bot actions', () => {
  it('queues only the known fields, for the logged user', async () => {
    const d = deps([channel]);
    await expect(createAction(access, 'verify-panel', { channelId: '123456', extra: 'x' }, d as never)).resolves.toEqual({ id: '7' });
    expect(d.sql.mock.calls[1].slice(1)).toEqual(['g1', 'u1', 'verify-panel', { channelId: '123456' }]);
    expect(d.audit).toHaveBeenCalledWith(expect.objectContaining({ operation: 'verify-panel', targetGuildId: 'g1' }));
  });

  it.each([
    ['access', {}, 'INVALID_KIND'],
    ['toString', {}, 'INVALID_KIND'],
    ['verify-panel', {}, 'REQUIRED'],
    ['bot-avatar', { url: 'http://169.254.169.254/' }, 'INVALID_FORMAT'],
    ['bot-name', { name: 'x' }, 'INVALID_FORMAT'],
  ])('refuses %s %o', async (kind, payload, code) => {
    const d = deps([]);
    await expect(createAction(access, kind, payload, d as never)).rejects.toMatchObject({ status: 422, code });
    expect(d.sql).not.toHaveBeenCalled();
  });

  it('refuses a channel the bot cannot write to', async () => {
    const d = deps([{ ...channel, bot_can_send: false }]);
    await expect(createAction(access, 'ticket-panel', { channelId: '123456' }, d as never)).rejects.toMatchObject({ code: 'CHANNEL_CANNOT_SEND' });
  });
});
