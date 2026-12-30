import { describe, expect, it } from 'vitest';
import { CONFIG_RULES, validateMapPatch } from '../configCatalog';

describe('dashboard config catalog', () => {
  it('contains all 29 log channel keys', () => {
    expect(Object.keys(CONFIG_RULES.channels).filter((key) => key.startsWith('log-'))).toHaveLength(29);
  });

  it('accepts a valid enum and rejects an invalid one', () => {
    expect(validateMapPatch('settings', { 'level:notify': 'channel' })).toEqual({ ok: true });
    expect(validateMapPatch('settings', { 'level:notify': 'invalid' })).toMatchObject({ ok: false, code: 'INVALID_ENUM' });
  });

  it('rejects unknown keys instead of silently dropping them', () => {
    expect(validateMapPatch('channels', { unknown: '1' })).toMatchObject({ ok: false, code: 'UNKNOWN_KEY', field: 'unknown' });
  });

  it('takes lists only as comma-separated text, the format the bot reads', () => {
    expect(validateMapPatch('settings', { 'sec:automod-keywords': 'a,b', 'sec:automod-content': 'hate,sexual:image' })).toEqual({ ok: true });
    expect(validateMapPatch('settings', { 'sec:automod-keywords': ['a', 'b'] })).toMatchObject({ code: 'INVALID_TYPE' });
    expect(validateMapPatch('settings', { 'sec:automod-content': 'sexual:image,hate:image' })).toMatchObject({ code: 'INVALID_ENUM' });
    expect(validateMapPatch('settings', { 'sec:automod-keywords': 'a'.repeat(501) })).toMatchObject({ code: 'TOO_LONG' });
  });

  it('rejects negative constrained numbers', () => {
    expect(validateMapPatch('settings', { 'eco:daily': -1 })).toMatchObject({ ok: false, code: 'OUT_OF_RANGE' });
  });

  it.each([
    ['sec:antiraid-lock-level', 'HIGH', 3],
    ['farm-items', 'Madeira\nFerro', 'Madeira: x'],
    ['mod:escalation', '3=timeout:1h30m,5=kick', '3=timeout'],
    ['level:ignored-channels', '123456789012345678,123456789012345679', 'geral'],
    ['perm:farm', '', 'qualquer-um'],
    ['perm:farm', 'gerente-farm,role:123456789012345678', 'role:x'],
    ['sec:antinuke-whitelist', 'user:123456789012345678,role:123456789012345678', '123456789012345678'],
    ['embed-color', '#5865F2', 'azul'],
    ['welcome:image', '', '1:2'],
    ['ticket:panel-images', '', '1:2'],
    ['ticket:ai-limit', 50, -1],
  ])('takes %s only in the format the bot reads', (key, good, bad) => {
    expect(validateMapPatch('settings', { [key]: good })).toEqual({ ok: true });
    expect(validateMapPatch('settings', { [key]: bad }).ok).toBe(false);
  });
});
