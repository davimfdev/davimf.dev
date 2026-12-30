import { describe, expect, it } from 'vitest';
import { CONFIG_RULES, CONTENT_CATEGORIES, validateMapPatch } from '../../../../netlify/functions/lib/dashboard/configCatalog';
import { formatRules, parseRules } from '../FieldControl';
import { configFields, contentCategories, type MapField } from '../sections/fields';

const all: MapField[] = Object.values(configFields).flat();

/** Aceitas pelo servidor, mas sem tela no /setup também: ajuste fino ou gravadas só pelo bot. */
const withoutScreen = ['sec:automod-window-s', 'sec:exempt-roles', 'sec:exempt-channels', 'farm-payout-cents', 'hierarchy-channel-id', 'hierarchy-message-id'];
const ownControl = ['welcome:image', 'ticket:panel-images'];

describe('config field definitions', () => {
  it('has a field for every key of the /setup, and none the server refuses', () => {
    const offered = new Set(all.map(({ column, key }) => `${column}/${key}`));
    const accepted = Object.entries(CONFIG_RULES).flatMap(([column, rules]) => Object.keys(rules)
      .filter((key) => !withoutScreen.includes(key) && !ownControl.includes(key)).map((key) => `${column}/${key}`));
    expect([...offered].sort()).toEqual(accepted.sort());
  });

  it('uses the same limits and options as the server', () => {
    for (const field of all) {
      const rule = CONFIG_RULES[field.column][field.key];
      if (field.kind === 'number') expect([field.key, field.min, field.max]).toEqual([field.key, rule.min, rule.max]);
      if (field.maxLength) expect([field.key, field.maxLength]).toEqual([field.key, rule.maxLength]);
      if (field.kind === 'select') expect(field.options?.map(({ value }) => value)).toEqual(rule.enum);
      if (typeof field.fallback === 'string') expect(validateMapPatch(field.column, { [field.key]: field.fallback })).toEqual({ ok: true });
    }
    expect(contentCategories.flatMap(({ switches }) => switches.map(({ key }) => key)).sort()).toEqual([...CONTENT_CATEGORIES].sort());
  });

  it('only takes whole domains, so nobody blocks every .com', () => {
    const ok = (value: string) => validateMapPatch('settings', { 'sec:links-blocked': value }).ok;
    expect(ok('site.com,https://outro.com.br/x,*.mais.io')).toBe(true);
    expect([ok('com'), ok('site.com,com'), ok('.'), ok('a b.com')]).toEqual([false, false, false, false]);
  });

  it('reads and writes the punishment rules in the bot format', () => {
    const rules = parseRules('3=timeout:1h30m,5=kick,7=tempban:7d');
    expect(rules).toEqual([{ warns: '3', action: 'timeout', seconds: 5400 }, { warns: '5', action: 'kick', seconds: null }, { warns: '7', action: 'tempban', seconds: 604800 }]);
    expect(formatRules(rules)).toBe('3=timeout:90m,5=kick,7=tempban:7d');
    expect(validateMapPatch('settings', { 'mod:escalation': formatRules(rules) })).toEqual({ ok: true });
  });
});
