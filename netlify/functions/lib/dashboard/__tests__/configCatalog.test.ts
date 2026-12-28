import { describe, expect, it } from 'vitest';
import { CONFIG_RULES, validateMapPatch } from '../configCatalog';

describe('dashboard config catalog', () => {
  it('contains all 24 log channel keys', () => {
    expect(Object.keys(CONFIG_RULES.channels).filter((key) => key.startsWith('log-'))).toHaveLength(24);
  });

  it('accepts a valid enum and rejects an invalid one', () => {
    expect(validateMapPatch('settings', { 'level:notify': 'canal' })).toEqual({ ok: true });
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
});
