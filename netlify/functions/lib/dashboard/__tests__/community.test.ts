import { describe, expect, it, vi } from 'vitest';
import { buildCommunityReport, eventStream, readCommunityLive, readCommunityReport, type DayRow } from '../community';

const TODAY = '2026-06-30';
const day = (ago: number) => new Date(Date.parse(TODAY) - ago * 86_400_000).toISOString().slice(0, 10);
const row = (ago: number, over: Partial<DayRow> = {}): DayRow => ({
  day: day(ago), members: 100, joins: 0, leaves: 0, active: 0, active_7: null, active_30: null, active_90: null, kept_7: null, kept_30: null,
  online_minutes: 1440, hours: Array.from({ length: 24 }, () => [0, 0] as [number, number]), channels: [], invites: [], modules: {}, ...over,
});
const vips = { active: 0, before: 0, expiring: [] };
const build = (rows: DayRow[], over = {}) => buildCommunityReport(rows, { days: 7, today: TODAY, since: day(200), disabledModules: [], vips, ...over });

describe('community report', () => {
  it('uses complete days only and leaves gaps where the bot was off', () => {
    const report = build([row(0, { joins: 50 }), row(1, { joins: 2 }), row(7, { joins: 3 }), row(8, { joins: 9 })]);
    expect([report.from, report.to]).toEqual([day(7), day(1)]);
    expect(report.totals.joins).toBe(5);
    expect(report.previousTotals?.joins).toBe(9);
    expect(report.points.map(({ joins }) => joins)).toEqual([3, null, null, null, null, null, 2]);
    expect(report.coverage).toEqual({ recorded: 2, partial: 0 });
  });

  it('does not compare with a period it did not follow entirely', () => {
    expect(build([row(1)], { since: day(14) }).comparable).toBe(true);
    expect(build([row(1)], { since: day(13) })).toMatchObject({ comparable: false, previousPoints: null, previousTotals: null });
    expect(build([], { since: null })).toMatchObject({ comparable: false, coverage: { recorded: 0 }, totals: { members: null, active: null, kept7: { joins: 0 } } });
  });

  it('measures retention on the people who already completed the window', () => {
    // Período = dias 7 a 1; quem completou 7 dias dentro dele entrou nos dias 14 a 8.
    const report = build([row(15, { joins: 9, kept_7: 9 }), row(14, { joins: 4, kept_7: 1 }), row(8, { joins: 6, kept_7: 4 }), row(3, { joins: 8 }), row(1)]);
    expect(report.totals.kept7).toEqual({ joins: 10, kept: 5 });
    expect(report.points.at(-1)?.retention).toBe(0.5);
  });

  it('counts distinct people by the window that ends in the last day', () => {
    expect(build([row(1, { active: 3, active_7: 10, active_30: 40 })]).totals.active).toBe(10);
  });

  it('averages the heat map by weekday, and never divides by days without data', () => {
    const hours = (messages: number) => Array.from({ length: 24 }, (_, hour) => [hour === 9 ? messages : 0, 0] as [number, number]);
    const monday = 1; // 2026-06-29
    const report = buildCommunityReport([row(1, { hours: hours(10) }), row(8, { hours: hours(20) })], { days: 30, today: TODAY, since: day(200), disabledModules: [], vips });
    expect(report.heat[monday][9]).toEqual([15, 0]);
    expect(report.heat[0][9]).toBeNull();
  });

  it('adds up channels, invites and only the modules that are on and have data', () => {
    const invite = { source: 'invite', code: 'abc', inviter: 'ana', joins: 2, stayed: 1 };
    const report = build([
      row(1, { channels: [['c1', 5, 0], ['v1', 0, 60]], invites: [invite, { source: 'unknown', code: null, inviter: null, joins: 3, stayed: 3 }], modules: { Tickets: { opened: 2 }, Sales: { approved: 1, cents: 500 }, Facs: { actions: 0 } } }),
      row(2, { channels: [['c1', 1, 0]], invites: [invite], modules: { Tickets: { opened: 1 } } }),
    ], { disabledModules: ['Sales'] });
    expect(report.topText).toEqual([{ id: 'c1', messages: 6, voiceMs: 0 }]);
    expect(report.topVoice.map(({ id }) => id)).toEqual(['v1']);
    expect(report.invites).toEqual({ unknown: 3, more: 0, rows: [{ ...invite, joins: 4, stayed: 2 }] });
    expect(report.modules).toEqual({ Tickets: { opened: 3 } });
  });
});

describe('community queries', () => {
  const missing = Object.assign(new Error('relation does not exist'), { code: '42P01' });

  it('treats a bot database without the tables as no data, not as an error', async () => {
    const sql = vi.fn(async (strings: TemplateStringsArray) => {
      const text = strings.join('?');
      if (text.includes('community_')) throw missing;
      return text.includes('AS today') ? [{ today: TODAY }] : text.includes('AS online') ? [{ online: true }] : [];
    });
    expect(await readCommunityReport('g1', 7, sql)).toMatchObject({ since: null, coverage: { recorded: 0 } });
    expect(await readCommunityLive('g1', sql)).toEqual({ online: true, updatedAt: null, state: null });
  });

  it('does not hide other failures', async () => {
    const sql = vi.fn(async (strings: TemplateStringsArray) => {
      if (strings.join('?').includes('community_days')) throw new Error('fora do ar');
      return [{ today: TODAY }];
    });
    await expect(readCommunityReport('g1', 7, sql)).rejects.toThrow('fora do ar');
  });
});

describe('event stream', () => {
  const collect = async (stream: ReadableStream<Uint8Array>) => {
    let text = '';
    for (const reader = stream.getReader(); ;) {
      const { done, value } = await reader.read();
      if (done) return text;
      text += new TextDecoder().decode(value);
    }
  };

  it('sends only what changed, pings when quiet and ends by itself', async () => {
    let calls = 0;
    const text = await collect(eventStream(async () => ({ n: ++calls < 4 ? 1 : 2 }), { every: 5, ping: 8, life: 60 }));
    expect(text.match(/data: \{"n":1\}/g)).toHaveLength(1);
    expect(text.match(/data: \{"n":2\}/g)).toHaveLength(1);
    expect(text).toContain(': ainda aqui');
  });

  it('stops reading when the client leaves', async () => {
    const read = vi.fn().mockResolvedValue(1);
    const reader = eventStream(read, { every: 5 }).getReader();
    await reader.read();
    await reader.cancel();
    const calls = read.mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(read.mock.calls.length).toBe(calls);
  });
});
