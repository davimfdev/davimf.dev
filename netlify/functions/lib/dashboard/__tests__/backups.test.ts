import { describe, expect, it, vi } from 'vitest';
import { createAction } from '../actions';
import { listBackups } from '../backups';
import type { GuildAccess } from '../types';

const id = '00000000-0000-4000-8000-000000000001';
const as = (accessLevel: 'support' | 'owner' | 'delegate') => ({ ok: true, userId: 'u1', guildId: 'g1', accessLevel }) as GuildAccess;
const deps = () => ({ sql: vi.fn().mockResolvedValue([{ id: '7' }]), audit: vi.fn() });
const restore = { id, keys: 'role:1,extra-channel:2', hash: 'a'.repeat(64), confirm: 'Aurora' };

describe('backup actions', () => {
  it.each([['backup-restore', restore], ['backup-delete', { id }], ['backup-settings', { interval: '24', keep: '7', keepDays: '0' }]])('keeps %s for the owner', async (kind, payload) => {
    const d = deps();
    await expect(createAction(as('delegate'), kind, payload, d as never)).rejects.toMatchObject({ status: 403, code: 'OWNER_ONLY' });
    expect(d.sql).not.toHaveBeenCalled();
    await expect(createAction(as('owner'), kind, payload, d as never)).resolves.toEqual({ id: '7' });
  });

  it('audits a restore without the item list, and not a comparison', async () => {
    const d = deps();
    await createAction(as('delegate'), 'backup-diff', { id }, d as never);
    expect(d.audit).not.toHaveBeenCalled();
    await createAction(as('owner'), 'backup-restore', restore, d as never);
    expect(d.audit).toHaveBeenCalledWith(expect.objectContaining({ operation: 'backup-restore', changeSummary: { id, hash: restore.hash, confirm: 'Aurora' } }));
  });

  it.each([['backup-diff', { id: '../x' }], ['backup-restore', { ...restore, hash: 'x' }], ['backup-preview', { id }]])('refuses a malformed %s', async (kind, payload) => {
    await expect(createAction(as('owner'), kind, payload, deps() as never)).rejects.toMatchObject({ status: 422 });
  });
});

describe('backup list', () => {
  it('only reads the asked guild and tells who the owner is', async () => {
    const sql = vi.fn().mockResolvedValue([]);
    await expect(listBackups(as('delegate'), sql)).resolves.toEqual({ isOwner: false, backups: [], restores: [] });
    expect(sql.mock.calls.every((call) => call[1] === 'g1')).toBe(true);
    expect((await listBackups(as('owner'), sql)).isOwner).toBe(true);
    expect((await listBackups(as('support'), sql)).isOwner).toBe(false);
  });
});
