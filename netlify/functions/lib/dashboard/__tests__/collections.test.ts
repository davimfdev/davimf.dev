import { describe, expect, it, vi } from 'vitest';
import { COLLECTION_TABLES, createCollectionItem, listCollection, removeCollectionItem, updateCollectionItem } from '../collections';
import type { GuildAccess } from '../types';

const access: GuildAccess = {
  ok: true, userId: 'u1', guildId: 'g1', accessLevel: 'owner', accessVia: 'owner',
  canManageAccess: true, roleDelegationAvailable: true,
};

describe('guild-scoped collections', () => {
  it('uses the table names from the applied BaseBot migration', () => {
    expect(COLLECTION_TABLES).toMatchObject({
      'self-roles': 'self_role_panels', quiz: 'quiz_questions', 'action-types': 'fac_action_types',
    });
  });

  it('scopes list queries by guild id', async () => {
    const sql = vi.fn().mockResolvedValue([{ id: 'item-1' }]);
    await listCollection('shop-items', access, sql as never);
    expect(JSON.stringify(sql.mock.calls[0])).toContain('g1');
  });

  it.each(['shop-items', 'self-roles'] as const)('soft deletes %s by guild and resource id', async (collection) => {
    const sql = vi.fn().mockResolvedValue([{ id: 'item-1' }]);
    await removeCollectionItem(collection, access, 'item-1', sql as never);
    const call = JSON.stringify(sql.mock.calls[0]);
    expect(call).toContain('enabled = false');
    expect(call).toContain('g1');
    expect(call).toContain('item-1');
  });

  /** Banco de mentira: todo cargo e categoria pedidos existem; as demais consultas devolvem `rows`. */
  const db = (rows: unknown[], roles: unknown[] = [{ role_id: '1', bot_can_assign: true }]) => vi.fn(async (strings: TemplateStringsArray) => {
    const query = strings.join('?');
    if (query.includes('guild_roles_snapshot WHERE')) return roles;
    if (query.includes('guild_channels_snapshot')) return [{}];
    return rows;
  });
  const item = { type: 'ROLE_PERM', role_id: '1', name: 'VIP', price: '100' };

  it('rejects a 26th enabled shop item', async () => {
    const sql = db(Array.from({ length: 25 }, (_, id) => ({ id })));
    await expect(createCollectionItem('shop-items', access, item, sql as never)).rejects.toMatchObject({ code: 'LIMIT_REACHED' });
  });

  it.each([
    ['shop-items', { ...item, price: 0 }, 'OUT_OF_RANGE', 'price'],
    ['shop-items', { ...item, type: 'ROLE_TEMP' }, 'REQUIRED', 'duration_s'],
    ['shop-items', { ...item, role_id: null }, 'REQUIRED', 'role_id'],
    ['ticket-categories', { name: 'T', staff_role_ids: ['1'] }, 'REQUIRED', 'discord_category_id'],
    ['ticket-categories', { name: 'T', discord_category_id: '9', staff_role_ids: [] }, 'REQUIRED', 'staff_role_ids'],
    ['ticket-categories', { name: 'T', emoji: ':x:', discord_category_id: '9', staff_role_ids: ['1'] }, 'INVALID_FORMAT', 'emoji'],
    ['action-types', { name: 'Banco', max_contingent: 0, min_contingent: 0, dirty_money: 0 }, 'REQUIRED', 'category'],
    ['ticket-categories', { name: 'T', discord_category_id: '9', staff_role_ids: ['1'], first_response_minutes: 0 }, 'OUT_OF_RANGE', 'first_response_minutes'],
    ['ticket-categories', { name: 'T', discord_category_id: '9', staff_role_ids: ['1'], form_questions: 'a\nb\nc\nd\ne' }, 'INVALID_FORMAT', 'form_questions'],
    ['ticket-categories', { name: 'T', discord_category_id: '9', staff_role_ids: ['1'], form_questions: 'a'.repeat(47) }, 'INVALID_FORMAT', 'form_questions'],
    ['ticket-states', { name: 'Novo' }, 'REQUIRED', 'position'],
    ['ticket-replies', { title: 'Oi', body: 'a'.repeat(1801) }, 'TOO_LONG', 'body'],
    ['verification-questions', { prompt: 'a'.repeat(46) }, 'TOO_LONG', 'prompt'],
  ] as const)('refuses an invalid %s before writing', async (name, data, code, field) => {
    const sql = db([]);
    await expect(createCollectionItem(name, access, data, sql as never)).rejects.toMatchObject({ status: 422, code, field });
    expect(JSON.stringify(sql.mock.calls)).not.toContain('INSERT');
  });

  it('refuses roles from another guild or above the bot', async () => {
    await expect(createCollectionItem('shop-items', access, item, db([], []) as never)).rejects.toMatchObject({ code: 'ROLE_NOT_FOUND' });
    await expect(createCollectionItem('shop-items', access, item, db([], [{ role_id: '1', bot_can_assign: false }]) as never))
      .rejects.toMatchObject({ code: 'ROLE_NOT_ASSIGNABLE' });
  });

  it('turns a repeated name and an item in use into readable errors', async () => {
    const failing = (code: string) => vi.fn().mockRejectedValue(Object.assign(new Error(), { code }));
    await expect(createCollectionItem('action-types', access, { name: 'B', category: 'GRANDE', max_contingent: 0, min_contingent: 0, dirty_money: 0 }, failing('23505') as never))
      .rejects.toMatchObject({ code: 'NAME_TAKEN' });
    await expect(removeCollectionItem('vip-plans', access, 'p1', failing('23503') as never)).rejects.toMatchObject({ code: 'IN_USE' });
  });

  it('writes the ticket deadlines, distribution and form, and leaves them empty when not set', async () => {
    const written = async (extra: object) => {
      const sql = db([]);
      sql.mockImplementation(async (strings: TemplateStringsArray) => (strings.join('?').includes('RETURNING') ? [{ id: 'c1' }] : strings.join('?').includes('guild_roles') ? [{ role_id: '1', bot_can_assign: false }] : [{}]));
      await updateCollectionItem('ticket-categories', access, 'c1', { name: 'T', discord_category_id: '9', staff_role_ids: ['1'], ...extra }, sql as never);
      return (sql.mock.calls.find(([strings]) => strings.join('').includes('UPDATE')) as unknown[]).slice(6, 10);
    };
    expect(await written({ first_response_minutes: '30', resolution_minutes: 1440, auto_assign: true, form_questions: 'Pedido*\nErro' })).toEqual([30, 1440, true, 'Pedido*\nErro']);
    expect(await written({ first_response_minutes: '', form_questions: '' })).toEqual([null, null, false, null]);
  });

  it.each(['ticket-states', 'ticket-tags', 'ticket-replies'] as const)('changes and removes %s only inside its guild', async (collection) => {
    const sql = db([]);
    const data = { name: 'N', position: 0, title: 'T', body: 'B' };
    await expect(updateCollectionItem(collection, access, 'x1', data, sql as never)).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
    await expect(removeCollectionItem(collection, access, 'x1', sql as never)).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
    for (const call of sql.mock.calls.filter(([strings]) => /UPDATE|DELETE/.test(strings.join('')))) expect(JSON.stringify(call)).toMatch(/g1.*x1/);
  });

  it('updates a self-role panel only inside its guild', async () => {
    const sql = db([]);
    await expect(updateCollectionItem('self-roles', access, 'panel-1', { title: 'T', style: 'menu', role_ids: ['1'] }, sql as never))
      .rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
    expect(JSON.stringify(sql.mock.calls.at(-1))).toMatch(/self_role_panels.*g1.*panel-1/);
  });
});
