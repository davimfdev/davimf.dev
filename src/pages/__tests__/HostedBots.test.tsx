// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dashboardApi, type HostedBot } from '../../features/bot-dashboard/api';
import HostedBots from '../HostedBots';

const bot = (over: Partial<HostedBot>): HostedBot => ({
  id: 'i1', botUserId: '1', clientName: 'Alfa', enabled: true, status: 'online', statusDetail: null, statusFresh: true, guilds: ['Cidade'], ...over,
});
const open = () => render(<MemoryRouter><HostedBots /></MemoryRouter>);

describe('HostedBots', () => {
  beforeEach(() => { vi.spyOn(window, 'confirm').mockReturnValue(true); });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('shows the real state of each bot', async () => {
    vi.spyOn(dashboardApi, 'hostedBots').mockResolvedValue([
      bot({}), bot({ id: 'i2', clientName: 'Beta', status: 'error', statusDetail: 'Token inválido' }),
      bot({ id: 'i3', clientName: 'Gama', statusFresh: false }), bot({ id: 'i4', clientName: 'Delta', enabled: false }),
    ]);
    open();
    expect(await screen.findByText('Online')).toBeTruthy();
    expect(screen.getByText('Token inválido')).toBeTruthy();
    expect(screen.getByText('Instalação sem resposta')).toBeTruthy();
    expect(screen.getByText('Suspenso')).toBeTruthy();
  });

  it('suspends only after confirmation', async () => {
    vi.spyOn(dashboardApi, 'hostedBots').mockResolvedValue([bot({})]);
    const set = vi.spyOn(dashboardApi, 'setHostedBot').mockResolvedValue({ ok: true });
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Suspender Alfa' }));
    expect(set).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Suspender Alfa' }));
    await waitFor(() => expect(set).toHaveBeenCalledWith('1', false));
  });

  it('clears the token after saving and explains a bot that arrives suspended', async () => {
    vi.spyOn(dashboardApi, 'hostedBots').mockResolvedValue([]);
    vi.spyOn(dashboardApi, 'saveHostedBot').mockResolvedValue({ botUserId: '9', botName: 'AlfaBot', created: true, enabled: false });
    open();
    fireEvent.change(await screen.findByLabelText('Cliente'), { target: { value: 'Alfa' } });
    fireEvent.change(screen.getByLabelText('Token do bot'), { target: { value: 'a.b.c' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar bot' }));
    expect(await screen.findByText(/data\/bots\/9\.db/)).toBeTruthy();
    expect((screen.getByLabelText('Token do bot') as HTMLInputElement).value).toBe('');
  });
});
