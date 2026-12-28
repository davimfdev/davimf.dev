// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dashboardApi } from '../../features/bot-dashboard/api';
import type { DashboardGuild } from '../../features/bot-dashboard/types';
import Dashboard from '../Dashboard';

const guild = (id: string, name: string, lastSeenAt: string): DashboardGuild => ({ id, name, lastSeenAt, botPresent: true, accessLevel: 'support' });
const old = [guild('1', 'Cantinho', 'antes'), guild('2', 'Colômbia', 'antes')];

describe('Dashboard sync', () => {
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

  async function press(after: DashboardGuild[]) {
    vi.useFakeTimers();
    vi.spyOn(dashboardApi, 'session').mockResolvedValue({ support: true } as never);
    const list = vi.spyOn(dashboardApi, 'guilds').mockResolvedValueOnce(old).mockResolvedValue(after);
    vi.spyOn(dashboardApi, 'syncGuilds').mockResolvedValue(old);
    render(<MemoryRouter><Dashboard /></MemoryRouter>);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    fireEvent.click(screen.getByRole('button', { name: 'Sincronizar agora' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    return list;
  }

  it('names the servers whose bot did not answer', async () => {
    await press([guild('1', 'Cantinho', 'agora'), old[1]]);
    expect(screen.getByRole('status').textContent).toBe('1 de 2 responderam. Sem resposta: Colômbia. O bot deles está desligado ou desatualizado.');
    expect(screen.getByRole('button', { name: 'Sincronizar agora' })).toHaveProperty('disabled', false);
  });

  it('stops waiting as soon as everyone answered', async () => {
    const list = await press(old.map((item) => ({ ...item, lastSeenAt: 'agora' })));
    expect(screen.getByRole('status').textContent).toBe('Todos os servidores responderam.');
    expect(list).toHaveBeenCalledTimes(2);
  });
});
