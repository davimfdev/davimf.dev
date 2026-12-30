// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildCommunityReport, type DayRow } from '../../../../netlify/functions/lib/dashboard/community';
import { dashboardApi, type CommunityLive, type CommunityReport } from '../api';
import { CommunityHistory } from '../CommunityHistory';
import { CommunityNow } from '../CommunityNow';
import { delta, metrics } from '../communityMetrics';
import { voice } from '../communityFormat';
import { RETRY, useCommunityLive } from '../useCommunityLive';
import { fakeContext, renderSection } from './context';

vi.mock('../CommunityChart', () => ({ default: ({ metric }: { metric: { label: string } }) => <p>Gráfico de {metric.label}</p> }));

const TODAY = '2026-06-30';
const day = (ago: number) => new Date(Date.parse(TODAY) - ago * 86_400_000).toISOString().slice(0, 10);
const rows = (length: number): DayRow[] => Array.from({ length }, (_, index) => ({
  day: day(index + 1), members: 200 - index, joins: 4, leaves: 1, active: 10, active_7: 25, active_30: 60, active_90: 90,
  kept_7: index >= 7 ? 2 : null, kept_30: null, online_minutes: 1440, hours: Array.from({ length: 24 }, (_, hour) => [hour === 20 ? 50 : 0, 0] as [number, number]),
  channels: [['c1', 50, 0], ['sumiu', 9, 0]], modules: { Tickets: { opened: 1 }, Sales: { approved: 0, cents: 0 } },
  invites: [{ source: 'invite', code: 'abc', inviter: 'bia', joins: 3, stayed: 2 }, { source: 'unknown', code: null, inviter: null, joins: 1, stayed: 1 }],
}));
const report = (length: number, over = {}, days = 7) => buildCommunityReport(rows(length), {
  days, today: TODAY, since: length ? day(length) : null, disabledModules: [], vips: { active: 2, before: 1, expiring: [{ userId: 'u1', plan: 'Ouro', expiresAt: '2026-07-04T12:00:00Z' }] }, ...over,
}) satisfies CommunityReport;
const live: CommunityLive = {
  online: true, updatedAt: '2026-06-30T12:00:00Z',
  state: { members: 1234, ping: 40, calls: [{ id: 'v1', name: 'Lounge', count: 3, people: ['ana', 'bia'] }], today: { joins: 1, leaves: 0, messages: 9, voiceMs: 5_400_000, active: 4 }, vipNames: { u1: 'duda' } },
};

beforeEach(() => { vi.useRealTimers(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('CommunityHistory', () => {
  it('shows the period, switches the chart and lists where people came from', async () => {
    vi.spyOn(dashboardApi, 'community').mockResolvedValue(report(20));
    renderSection(<CommunityHistory live={live} />);
    expect(await screen.findByText('Gráfico de Membros')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Mensagens/ }));
    expect(await screen.findByText('Gráfico de Mensagens')).toBeTruthy();
    for (const text of ['bia', '# geral', '# Canal apagado', 'duda', '7 tickets abertos']) expect(screen.getByText(text)).toBeTruthy();
    expect(screen.getByText(/7 entradas ficaram sem convite identificado/)).toBeTruthy();
    expect(screen.queryByText(/orçamento/)).toBeNull(); // módulo ligado, mas sem movimento
    expect(screen.queryByRole('heading', { name: 'Níveis' })).toBeNull(); // sistema desligado
  });

  it('asks for the chosen period', async () => {
    const community = vi.spyOn(dashboardApi, 'community').mockImplementation(async (_guild, days) => report(20, {}, days));
    renderSection(<CommunityHistory live={null} />);
    await screen.findByText('Gráfico de Membros');
    expect(community).toHaveBeenLastCalledWith('g1', 30, expect.anything());
    fireEvent.click(screen.getByRole('button', { name: '90 dias' }));
    await waitFor(() => expect(community).toHaveBeenLastCalledWith('g1', 90, expect.anything()));
    expect(screen.getByRole('button', { name: '90 dias' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('hides the numbers of a module that is off', async () => {
    vi.spyOn(dashboardApi, 'community').mockResolvedValue(report(20));
    renderSection(<CommunityHistory live={null} />, fakeContext({}, { moduleOn: () => false }));
    await screen.findByText('Gráfico de Membros');
    expect(screen.queryByText('7 tickets abertos')).toBeNull();
  });

  it.each([
    [report(0), 'Ainda não há histórico'],
    [report(0, { since: TODAY }), /A contagem começou hoje/],
    [report(0, { since: day(90) }), /O bot ficou desligado nesses dias/],
  ])('explains why there is nothing to show', async (empty, text) => {
    vi.spyOn(dashboardApi, 'community').mockResolvedValue(empty);
    renderSection(<CommunityHistory live={null} />);
    expect(await screen.findByText(text)).toBeTruthy();
  });

  it('says when the history is shorter than the period, without inventing a comparison', async () => {
    vi.spyOn(dashboardApi, 'community').mockResolvedValue(report(3));
    renderSection(<CommunityHistory live={null} />);
    expect(await screen.findByText(/O bot começou a contar em 27\/06\/2026.*dois períodos completos/)).toBeTruthy();
    expect(screen.queryByText(/[↑↓]/)).toBeNull();
  });

  it('offers to try again after an error', async () => {
    const community = vi.spyOn(dashboardApi, 'community').mockRejectedValueOnce(new Error('fora do ar')).mockResolvedValue(report(20));
    renderSection(<CommunityHistory live={null} />);
    expect((await screen.findByRole('alert')).textContent).toContain('Fora do ar');
    fireEvent.click(screen.getByRole('button', { name: /Tentar de novo/ }));
    expect(await screen.findByText('Gráfico de Membros')).toBeTruthy();
    expect(community).toHaveBeenCalledTimes(2);
  });
});

describe('CommunityNow', () => {
  it('shows who is in call and the names that did not fit', () => {
    render(<CommunityNow live={live} link="live" />);
    for (const text of ['1.234', 'Ao vivo', 'Lounge', 'ana, bia e mais 1', '1,5 h']) expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByText('Tickets abertos')).toBeNull();
  });

  it('never presents old numbers as current', () => {
    const { rerender } = render(<CommunityNow live={{ ...live, online: false }} link="live" />);
    expect(screen.getByRole('status').textContent).toContain('Bot sem sinal. Números de 30/06/2026');
    rerender(<CommunityNow live={live} link="lost" />);
    expect(screen.getByRole('status').textContent).toContain('Sem conexão. Números de');
    rerender(<CommunityNow live={{ online: true, updatedAt: null, state: null }} link="live" />);
    expect(screen.getByText(/ainda não envia os números ao vivo/)).toBeTruthy();
  });
});

describe('metrics', () => {
  it('compares each number in its own unit', () => {
    const { totals } = report(20);
    const say = (id: string, now: object, before: object | null) => delta(metrics.find((metric) => metric.id === id)!, { ...totals, ...now }, before && { ...totals, ...before });
    expect(say('members', { members: 110 }, { members: 100 })).toBe('↑ 10');
    expect(say('messages', { messages: 50 }, { messages: 100 })).toBe('↓ 50%');
    expect(say('retention', { kept7: { joins: 10, kept: 6 } }, { kept7: { joins: 10, kept: 5 } })).toBe('↑ 10 p.p.');
    expect(say('messages', { messages: 50 }, { messages: 0 })).toBeNull();
    expect(say('messages', { messages: 50 }, null)).toBeNull();
    expect([voice(90_000), voice(5_400_000), voice(360_000_000)]).toEqual(['2 min', '1,5 h', '100 h']);
  });
});

describe('useCommunityLive', () => {
  class FakeSource {
    static CLOSED = 2;
    static all: FakeSource[] = [];
    readyState = 0;
    onmessage?: (event: { data: string }) => void;
    onerror?: () => void;
    close = vi.fn(() => { this.readyState = 2; });
    constructor(public url: string) { FakeSource.all.push(this); }
  }
  const Probe = () => { const { live: now, link } = useCommunityLive('g1'); return <p>{link} {now?.state?.members ?? '-'}</p>; };
  const last = () => FakeSource.all[FakeSource.all.length - 1];
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  beforeEach(() => { FakeSource.all = []; vi.stubGlobal('EventSource', FakeSource); vi.useFakeTimers(); });
  afterEach(() => vi.useRealTimers());

  it('falls back to polling when the stream is refused, and goes back to it', async () => {
    const poll = vi.spyOn(dashboardApi, 'communityLive').mockResolvedValue(live);
    render(<Probe />);
    act(() => last().onmessage!({ data: JSON.stringify(live) }));
    expect(screen.getByText('live 1234')).toBeTruthy();
    last().readyState = 2;
    await act(async () => last().onerror!());
    expect(screen.getByText('polling 1234')).toBeTruthy();
    await wait(RETRY);
    expect(FakeSource.all).toHaveLength(2);
    act(() => last().onmessage!({ data: JSON.stringify(live) }));
    expect(screen.getByText('live 1234')).toBeTruthy();
    expect(poll).toHaveBeenCalledOnce();
  });

  it('gives up on a stream that opens but says nothing', async () => {
    vi.spyOn(dashboardApi, 'communityLive').mockRejectedValue(new Error('x'));
    render(<Probe />);
    await wait(10_000);
    expect(last().close).toHaveBeenCalled();
    expect(screen.getByText('lost -')).toBeTruthy();
  });

  it('lets the browser reconnect by itself without changing what is on screen', async () => {
    const poll = vi.spyOn(dashboardApi, 'communityLive');
    render(<Probe />);
    act(() => last().onmessage!({ data: JSON.stringify(live) }));
    act(() => last().onerror!());
    await wait(3000);
    act(() => last().onmessage!({ data: JSON.stringify(live) }));
    await wait(60_000);
    expect(screen.getByText('live 1234')).toBeTruthy();
    expect(FakeSource.all).toHaveLength(1);
    expect(poll).not.toHaveBeenCalled();
  });

  it('closes the connection while the tab is hidden and when leaving', () => {
    const { unmount } = render(<Probe />);
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(FakeSource.all[0].close).toHaveBeenCalled();
    expect(FakeSource.all).toHaveLength(1);
    hidden.mockReturnValue(false);
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(FakeSource.all).toHaveLength(2);
    unmount();
    expect(FakeSource.all[1].close).toHaveBeenCalled();
  });
});
