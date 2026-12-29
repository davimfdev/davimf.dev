import { describe, expect, it } from 'vitest';
import { applyConfigChanges, configDiff, mergeConfigColumn, collectionKeyFor, applyCollectionMutation } from '../optimistic';
import type { GuildConfigResponse } from '../api';

describe('mergeConfigColumn', () => {
  it('replaces one column and preserves the others immutably', () => {
    const data = { config: { channels: { a: '1' }, roles: { b: '2' } } } as unknown as GuildConfigResponse;
    const next = mergeConfigColumn(data, 'channels', { a: '9' });
    expect(next.config.channels).toEqual({ a: '9' });
    expect(next.config.roles).toEqual({ b: '2' });
    expect(next).not.toBe(data);
  });
});

describe('configDiff', () => {
  it('sends only changed fields, leaving out keys and formats the site does not know', () => {
    const before = { 'log-vip': '1', 'eco:daily': '300', 'level:notify': 'dm', list: ['a'] };
    expect(configDiff(before, { ...before, list: ['a'], 'mod:warn-ttl-days': 5 })).toEqual({ set: { 'mod:warn-ttl-days': 5 }, remove: [] });
  });
  it('removes a field that was cleared', () => {
    expect(configDiff({ staff: '1' }, { staff: undefined })).toEqual({ set: {}, remove: ['staff'] });
    expect(configDiff({ 'perm:farm': 'lider' }, { 'perm:farm': '' })).toEqual({ set: { 'perm:farm': '' }, remove: [] });
  });
  it('merges the same changes into the page, keeping what another card saved', () => {
    const data = { config: { settings: { a: 1, b: 2 } } } as unknown as GuildConfigResponse;
    expect(applyConfigChanges(data, 'settings', { b: undefined, c: 3 }).config.settings).toEqual({ a: 1, c: 3 });
  });
});

describe('collectionKeyFor', () => {
  it('maps kebab collection names to data.collections keys', () => {
    expect(collectionKeyFor('ticket-categories')).toBe('ticketCategories');
    expect(collectionKeyFor('shop-items')).toBe('shopItems');
  });
  it('maps action-types to actionTypes', () => {
    expect(collectionKeyFor('action-types')).toBe('actionTypes');
  });
  it('returns null for an unknown collection', () => {
    expect(collectionKeyFor('nope')).toBeNull();
  });
});

describe('applyCollectionMutation', () => {
  const base: Record<string, unknown[]> = { shopItems: [{ id: '1', name: 'A' }] };
  it('appends the new item on POST', () => {
    const next = applyCollectionMutation(base, 'shopItems', 'POST', { id: '2', name: 'B' }, undefined);
    expect(next.shopItems).toHaveLength(2);
  });
  it('replaces the row when creating an id that exists, like a level reward', () => {
    expect(applyCollectionMutation({ levelRewards: [{ id: 5, role_id: 'a' }] }, 'levelRewards', 'POST', { id: 5, role_id: 'b' }, undefined).levelRewards).toEqual([{ id: 5, role_id: 'b' }]);
  });
  it('replaces the matching item on PATCH', () => {
    const next = applyCollectionMutation(base, 'shopItems', 'PATCH', { id: '1', name: 'Z' }, '1');
    expect((next.shopItems[0] as Record<string, unknown>).name).toBe('Z');
  });
  it('removes the item by resourceId on DELETE', () => {
    const next = applyCollectionMutation(base, 'shopItems', 'DELETE', undefined, '1');
    expect(next.shopItems).toHaveLength(0);
  });
});
