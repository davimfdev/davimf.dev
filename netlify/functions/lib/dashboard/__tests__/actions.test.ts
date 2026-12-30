import { describe, expect, it, vi } from 'vitest';
import { createAction, MEMBER_ACTIONS, readAction } from '../actions';
import { decryptToken } from '../crypto';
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
    ['ticket-images', { urls: 'https://a/1.png\nhttp://a/2.png' }, 'INVALID_FORMAT'],
    ['ticket-images', { urls: Array(5).fill('https://a/1.png').join('\n') }, 'INVALID_FORMAT'],
  ])('refuses %s %o', async (kind, payload, code) => {
    const d = deps([]);
    await expect(createAction(access, kind, payload, d as never)).rejects.toMatchObject({ status: 422, code });
    expect(d.sql).not.toHaveBeenCalled();
  });

  it('refuses a channel the bot cannot write to', async () => {
    const d = deps([{ ...channel, bot_can_send: false }]);
    await expect(createAction(access, 'ticket-panel', { channelId: '123456' }, d as never)).rejects.toMatchObject({ code: 'CHANNEL_CANNOT_SEND' });
  });

  it('audits a command, never what was typed in a form or a simple read', async () => {
    const d = { sql: vi.fn().mockResolvedValue([{ id: '7' }]), audit: vi.fn() };
    await createAction(access, 'command', { name: 'ban', options: '{"usuario":"1"}' }, d as never);
    expect(d.audit).toHaveBeenLastCalledWith(expect.objectContaining({ operation: 'command', changeSummary: { name: 'ban', options: '{"usuario":"1"}', channelId: '' } }));
    await createAction(access, 'modal', { modalId: '123456789012345678', values: '{"motivo":"segredo"}' }, d as never);
    expect(d.audit).toHaveBeenLastCalledWith(expect.objectContaining({ changeSummary: { modalId: '123456789012345678' } }));
    await createAction(access, 'members', { sort: 'xp' }, d as never);
    expect(d.audit).toHaveBeenCalledTimes(2);
  });

  it('reviews an incident without copying the note to the audit, and never for a plain member', async () => {
    const d = { sql: vi.fn().mockResolvedValue([{ id: '7' }]), audit: vi.fn() };
    await createAction(access, 'security', { status: 'queue', days: '30' }, d as never);
    expect(d.audit).not.toHaveBeenCalled();
    await createAction(access, 'security-review', { id: '9', decision: 'dismiss', note: 'relato da pessoa' }, d as never);
    expect(d.sql.mock.lastCall?.[4]).toMatchObject({ note: 'relato da pessoa' }); // o bot lê a anotação como texto: só a do cliente vai cifrada
    expect(d.audit).toHaveBeenLastCalledWith(expect.objectContaining({ operation: 'security-review', changeSummary: { id: '9', decision: 'dismiss' } }));
    await expect(createAction(access, 'security-review', { id: '9', decision: 'ban' }, deps([]) as never)).rejects.toMatchObject({ code: 'INVALID_FORMAT' });
    await expect(createAction(access, 'security', { status: "x' or 1" }, deps([]) as never)).rejects.toMatchObject({ code: 'INVALID_FORMAT' });
    expect(['security', 'security-review', 'security-release'].some((kind) => MEMBER_ACTIONS.has(kind))).toBe(false);
  });

  it('queues an automation without copying its texts to the audit, and refuses what is not one', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const d = { sql: vi.fn().mockResolvedValue([{ id: '7' }]), audit: vi.fn() };
    await createAction(access, 'automation-save', { name: 'Oi', definition: '{"trigger":"member_join"}' }, d as never);
    expect(d.sql.mock.calls[0].slice(1)).toEqual(['g1', 'u1', 'automation-save', { id: '', name: 'Oi', definition: '{"trigger":"member_join"}' }]);
    expect(d.audit).toHaveBeenLastCalledWith(expect.objectContaining({ operation: 'automation-save', changeSummary: { id: '', name: 'Oi' } }));
    await createAction(access, 'automation-simulate', { definition: '{}', sample: '{}' }, d as never);
    await createAction(access, 'automation-runs', { id, before: '9' }, d as never);
    expect(d.audit).toHaveBeenCalledTimes(1);
    await expect(createAction(access, 'automation-state', { id, state: 'tudo' }, d as never)).rejects.toMatchObject({ code: 'INVALID_FORMAT' });
    await expect(createAction(access, 'automation-state', { id: 'x', state: 'on' }, d as never)).rejects.toMatchObject({ code: 'INVALID_FORMAT' });
    await expect(createAction(access, 'automation-save', { name: 'Oi', definition: 'x'.repeat(30_001) }, d as never)).rejects.toMatchObject({ code: 'TOO_LONG' });
    expect(MEMBER_ACTIONS.has('automation-save')).toBe(false);
  });

  it('queues what a VIP asks about their own VIP, with nothing that names another one', async () => {
    const vip = { userId: 'u1', guildId: 'g1', accessLevel: 'member' as const };
    const d = deps([{ recent: 0 }]);
    await createAction(vip, 'vip-role', { name: 'Rainha', color: '#e67e22', grantId: 'outro' }, d as never);
    expect(d.sql.mock.calls[1].slice(1)).toEqual(['g1', 'u1', 'vip-role', { name: 'Rainha', color: '#e67e22', emoji: '' }]);
    await expect(createAction(vip, 'vip-role', { name: 'x', color: 'red' }, deps([]) as never)).rejects.toMatchObject({ code: 'INVALID_FORMAT' });
    await expect(createAction(vip, 'vip-access', { userId: 'x', on: '1' }, deps([]) as never)).rejects.toMatchObject({ code: 'INVALID_FORMAT' });
  });

  it('queues a seller request without copying the Pix key to the audit, and slows down a flood', async () => {
    const seller = { userId: 'u1', guildId: 'g1', accessLevel: 'member' as const };
    const key = { type: 'CPF', value: '52998224725', name: 'Ana' };
    const d = deps([{ recent: 29 }]);
    await expect(createAction(seller, 'pix-save', key, d as never)).resolves.toEqual({ id: '7' });
    expect(d.sql.mock.calls[1].slice(1)).toEqual(['g1', 'u1', 'pix-save', { id: '', userId: '', ...key }]);
    expect(d.audit).not.toHaveBeenCalled();
    const flood = deps([{ recent: 30 }]);
    await expect(createAction(seller, 'pix', {}, flood as never)).rejects.toMatchObject({ status: 429 });
    expect(flood.sql).toHaveBeenCalledTimes(1);
  });

  it('queues what an agent asks about a ticket, without copying the conversation to the audit', async () => {
    const agent = { userId: 'u1', guildId: 'g1', accessLevel: 'member' as const };
    const id = 'aaaaaaaaaaaa';
    const d = deps([{ recent: 0 }]);
    await createAction(agent, 'ticket-reply', { id, text: 'Oi', agent: 'outro' }, d as never);
    expect(d.sql.mock.calls[1].slice(1)).toEqual(['g1', 'u1', 'ticket-reply', { id, text: 'Oi' }]);
    expect(d.audit).not.toHaveBeenCalled();
    await expect(createAction(agent, 'ticket-update', { id, field: 'tags', value: '' }, deps([{ recent: 0 }]) as never)).resolves.toEqual({ id: '7' });
    for (const [kind, payload, code] of [
      ['ticket', { id: 'x' }, 'INVALID_FORMAT'], ['ticket', {}, 'REQUIRED'], ['ticket-reply', { id, text: '' }, 'REQUIRED'],
      ['ticket-update', { id, field: 'status', value: 'CLOSED' }, 'INVALID_FORMAT'], ['ticket-ai', { id, mode: 'send' }, 'INVALID_FORMAT'],
      ['tickets-closed', { page: '-1' }, 'INVALID_FORMAT'], ['ticket-stats', { days: '31' }, 'INVALID_FORMAT'],
    ] as const) await expect(createAction(agent, kind, payload, deps([]) as never), kind).rejects.toMatchObject({ code });
  });

  it('queues a payment key encrypted and keeps it out of the audit', async () => {
    process.env.BOT_TOKENS_KEY = Buffer.alloc(32, 7).toString('base64');
    const d = { sql: vi.fn().mockResolvedValue([{ id: '7' }]), audit: vi.fn() };
    await createAction(access, 'catalog-store', { id: 'aaaaaaaaaaaa', inStore: '1', delivery: 'keys', content: 'chave-segredo\noutra' }, d as never);
    const { content } = d.sql.mock.calls[0][4] as { content: string };
    expect(decryptToken(content, 'BOT_TOKENS_KEY')).toBe('chave-segredo\noutra');
    expect(JSON.stringify([content, d.audit.mock.calls])).not.toContain('segredo');
    d.sql.mockClear();
    await createAction(access, 'mp-save', { service: 'mercadopago', token: ' APP_USR-1-segredo ' }, d as never);
    const { token } = d.sql.mock.calls[0][4] as { token: string };
    expect(token).not.toContain('segredo');
    expect(decryptToken(token, 'BOT_TOKENS_KEY')).toBe('APP_USR-1-segredo');
    expect(d.audit).toHaveBeenCalledWith(expect.objectContaining({ operation: 'mp-save', changeSummary: { userId: '', service: 'mercadopago' } }));
  });

  it('queues what the seller asks about an order, with the customer data encrypted', async () => {
    process.env.BOT_TOKENS_KEY = Buffer.alloc(32, 7).toString('base64');
    const d = { sql: vi.fn().mockResolvedValue([{ id: '7' }]), audit: vi.fn() };
    for (const id of ['aaaaaaaaaaaa', 'v12']) await expect(createAction(access, 'order-refund', { id }, d as never)).resolves.toEqual({ id: '7' });
    for (const id of ['', 'v', "v1' OR 1=1"]) await expect(createAction(access, 'order-refund', { id }, d as never)).rejects.toMatchObject({ status: 422 });
    expect(d.audit).toHaveBeenCalledTimes(2);
    d.sql.mockClear();
    await createAction(access, 'customer-save', { userId: '123456789012345678', contact: 'bia@segredo.com', note: '' }, d as never);
    const { contact, note } = d.sql.mock.calls[0][4] as { contact: string; note: string };
    expect([decryptToken(contact, 'BOT_TOKENS_KEY'), note]).toEqual(['bia@segredo.com', '']);
    expect(JSON.stringify([contact, d.audit.mock.calls])).not.toContain('segredo');
  });

  it('takes the benefit of a product and audits who takes one back', async () => {
    const d = { sql: vi.fn().mockResolvedValue([{ id: '7' }]), audit: vi.fn() };
    const product = { id: 'aaaaaaaaaaaa', inStore: '1', delivery: 'benefit' };
    await expect(createAction(access, 'catalog-store', { ...product, kind: 'vip', ref: 'p1', days: '30', recurring: '1' }, d as never)).resolves.toEqual({ id: '7' });
    await expect(createAction(access, 'catalog-store', { ...product, kind: 'admin' }, d as never)).rejects.toMatchObject({ code: 'INVALID_FORMAT', field: 'kind' });
    await expect(createAction(access, 'catalog-store', { ...product, kind: 'coins', amount: '-5' }, d as never)).rejects.toMatchObject({ field: 'amount' });
    d.audit.mockClear();
    await createAction(access, 'benefits', {}, d as never);
    expect(d.audit).not.toHaveBeenCalled();
    await createAction(access, 'benefit-revoke', { id: '12' }, d as never);
    expect(d.audit).toHaveBeenCalledWith(expect.objectContaining({ operation: 'benefit-revoke', changeSummary: { id: '12' } }));
    await expect(createAction({ ...access, accessLevel: 'member' }, 'benefit-revoke', {}, d as never)).rejects.toMatchObject({ code: 'REQUIRED' });
  });

  it('takes at most 12 card installments', async () => {
    const d = { sql: vi.fn().mockResolvedValue([{ id: '7' }]), audit: vi.fn() };
    await expect(createAction(access, 'mp-card', { userId: '123456789012345678', max: '12' }, d as never)).resolves.toEqual({ id: '7' });
    await expect(createAction(access, 'mp-card', { userId: '123456789012345678', max: '13' }, d as never)).rejects.toMatchObject({ status: 422 });
    await expect(createAction(access, 'mp-fee', { userId: '123456789012345678', fee: '4,98' }, d as never)).resolves.toEqual({ id: '7' });
    await expect(createAction(access, 'mp-fee', { userId: '123456789012345678', fee: '-5' }, d as never)).rejects.toMatchObject({ status: 422 });
  });

  it('holds the answer until the bot finishes, only for who asked', async () => {
    const sql = vi.fn().mockResolvedValueOnce([{ status: 'running', result: null }]).mockResolvedValue([{ status: 'done', result: 'ok' }]);
    await expect(readAction({ guildId: 'g1', userId: 'u1' }, '7', sql as never)).resolves.toEqual({ status: 'done', result: 'ok' });
    expect(sql.mock.calls[1].slice(1)).toEqual(['7', 'g1', 'u1']);
  });

  it('queues a template without copying it to the audit, and does not audit previews', async () => {
    const d = deps([{ id: '9' }]);
    const plan = { id: 'loja', template: '{"format":"basebot-template"}', choices: '{}', overwrite: '0' };
    await createAction(access, 'template-apply', { ...plan, seen: 'abc123', confirm: '1' }, d as never);
    expect(d.sql.mock.calls[0]).toContainEqual({ ...plan, seen: 'abc123', confirm: '1' });
    expect(d.audit.mock.calls[0][0].changeSummary).toEqual({ id: 'loja', choices: '{}', overwrite: '0', seen: 'abc123', confirm: '1' });
    await createAction(access, 'template-preview', plan, d as never);
    expect(d.audit).toHaveBeenCalledTimes(1);
    await expect(createAction(access, 'template-apply', plan, d as never)).rejects.toMatchObject({ code: 'REQUIRED' });
    await expect(createAction(access, 'template-save', { template: 'x'.repeat(60_001) }, d as never)).rejects.toMatchObject({ code: 'TOO_LONG' });
    await expect(createAction({ ...access, accessLevel: 'member' }, 'template-delete', { id: '../x' }, d as never)).rejects.toMatchObject({ code: 'INVALID_FORMAT' });
  });

  it('answers right away when a running request has progress to tell', async () => {
    const sql = vi.fn().mockResolvedValue([{ status: 'running', result: '{"done":1}' }]);
    await expect(readAction({ guildId: 'g1', userId: 'u1' }, '7', sql as never)).resolves.toEqual({ status: 'running', result: '{"done":1}' });
    expect(sql).toHaveBeenCalledTimes(1);
  });
});
