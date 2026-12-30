import { describe, expect, it, vi } from 'vitest';
import { patchMap } from '../../guildConfig';
import { createAction } from '../actions';
import { updateDashboardAccess } from '../access';
import { writeAudit } from '../audit';
import { createCollectionItem } from '../collections';
import { patchGuildConfig } from '../guildConfig';
import { updateDisabledModules } from '../modules';
import type { GuildAccess } from '../types';

const access: GuildAccess = {
  ok: true, userId: '1', guildId: 'g1', accessLevel: 'support', accessVia: 'support',
  canManageAccess: true, roleDelegationAvailable: true,
};

/** Falha se um parâmetro `::jsonb` chegar como string: o postgres.js serializaria de novo e o bot não leria. */
function strictSql() {
  return vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
    values.forEach((value, i) => {
      if (strings[i + 1].startsWith('::jsonb')) expect(value).toBeTypeOf('object');
    });
    return [{ id: 'x', bot_can_assign: true }];
  });
}

describe('parâmetros jsonb', () => {
  it('vão como objeto em toda gravação da config do bot', async () => {
    const sql = strictSql();
    const audit = vi.fn();
    for (const column of ['channels', 'roles', 'toggles', 'settings'] as const) {
      await patchGuildConfig(access, { column, set: {}, remove: [] }, { sql, audit } as never);
      await patchMap('g1', column, {}, '1', sql);
    }
    await updateDashboardAccess(access, { users: [], roles: [] }, { sql, audit, validateRoleIds: vi.fn() });
    await updateDisabledModules(access, ['Facs'], 'pedido do cliente', { sql, audit });
    await createCollectionItem('ticket-categories', access, { name: 'T', discord_category_id: '9', staff_role_ids: ['1'] }, sql);
    await createAction(access, 'bot-nick', { nick: 'Zé' }, { sql, audit });
    await writeAudit({ actorUserId: '1', accessLevel: 'support', targetGuildId: 'g1', method: 'PATCH', route: '/', operation: 'x', resourceType: 'x', changeSummary: {}, result: 'success' }, sql);
    expect(sql).toHaveBeenCalled();
  });
});
