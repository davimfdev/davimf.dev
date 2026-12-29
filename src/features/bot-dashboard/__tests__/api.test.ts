import { afterEach, describe, expect, it, vi } from 'vitest';
import { dashboardApi, waitForBot } from '../api';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('dashboardApi', () => {
  it('always uses the opaque cookie session and the public /api routes', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => [] });
    vi.stubGlobal('fetch', fetchMock);
    await dashboardApi.guilds();
    expect(fetchMock).toHaveBeenCalledWith('/api/bot-guilds', expect.objectContaining({ credentials: 'include' }));
  });

  it('surfaces stable backend error codes', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false, status: 409, json: async () => ({ error: { code: 'SNAPSHOT_STALE', message: 'stale' } }),
    }));
    await expect(dashboardApi.config('123')).rejects.toMatchObject({ code: 'SNAPSHOT_STALE', status: 409 });
  });

  it('gives up when the bot never picks the request, but waits for one in progress', async () => {
    vi.useFakeTimers();
    const lost = vi.fn().mockResolvedValue({ status: 'pending', result: null });
    const failure = expect(waitForBot(lost)).rejects.toThrow('O bot não respondeu');
    await vi.advanceTimersByTimeAsync(60_000);
    await failure;
    expect(lost).toHaveBeenCalledTimes(16);

    let reads = 0;
    const slow = waitForBot(async () => ({ status: ++reads < 40 ? 'running' as const : 'done' as const, result: 'ok' }));
    await vi.advanceTimersByTimeAsync(90_000);
    await expect(slow).resolves.toMatchObject({ result: 'ok' });
  });
});
