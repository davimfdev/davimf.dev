import { describe, expect, it } from 'vitest';
import { CONFIG_RULES, CONTENT_CATEGORIES } from '../../../../netlify/functions/lib/dashboard/configCatalog';
import { automodSettingFields, automodToggleFields, channelFields, contentFields, roleFields, toggleFields, settingFields } from '../sections/fields';

describe('config field definitions', () => {
  it('has the expected field counts', () => {
    expect(channelFields).toHaveLength(8);
    expect(roleFields).toHaveLength(5);
    expect(toggleFields).toHaveLength(8);
    expect(settingFields).toHaveLength(5);
  });
  it('only offers AutoMod fields the server accepts', () => {
    expect(contentFields.flatMap((f) => f.switches?.map((s) => s.key)).sort()).toEqual([...CONTENT_CATEGORIES].sort());
    expect(automodToggleFields.every((f) => CONFIG_RULES.toggles[f.key])).toBe(true);
    for (const f of automodSettingFields) expect(CONFIG_RULES.settings[f.key]).toMatchObject({ ...(f.min && { min: f.min, max: f.max }), ...(f.maxLength && { maxLength: f.maxLength }) });
  });
  it('tags each group with its kind and keeps the level:notify options', () => {
    expect(channelFields.every((f) => f.kind === 'channel')).toBe(true);
    expect(roleFields.every((f) => f.kind === 'role')).toBe(true);
    expect(toggleFields.every((f) => f.kind === 'boolean')).toBe(true);
    expect(settingFields.find((f) => f.key === 'level:notify')?.options).toHaveLength(4);
  });
});
