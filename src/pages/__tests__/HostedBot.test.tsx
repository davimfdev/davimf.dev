// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dashboardApi, DashboardApiError, type HostedBotDetails } from '../../features/bot-dashboard/api';
import HostedBot from '../HostedBot';

const bot: HostedBotDetails = {
  botUserId: '1', clientName: 'Alfa', enabled: true, status: 'online', statusDetail: null, statusFresh: true,
  version: null, startedAt: null, isPublic: true, inviteUrl: 'https://discord.com/oauth2/authorize?client_id=99',
  profile: { username: 'AlfaBot', avatar: 'a1', banner: null, description: 'Oi', tags: ['rp'] },
  presence: { status: 'online', activities: [{ type: 'watching', text: 'a cidade', active: true, seconds: 60 }] },
  guilds: [{ id: '5', name: 'Cidade', icon: null, members: 1200, admin: true, configurable: true }],
};
const open = () => render(<MemoryRouter initialEntries={['/dashboard/bots/1']}><Routes><Route path="/dashboard/bots/:botUserId" element={<HostedBot />} /></Routes></MemoryRouter>);

describe('HostedBot', () => {
  let manage: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    vi.spyOn(dashboardApi, 'hostedBot').mockResolvedValue(bot);
    manage = vi.spyOn(dashboardApi, 'manageHostedBot').mockResolvedValue({ ok: true });
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('lists the servers and offers the invite link', async () => {
    open();
    expect(await screen.findByText('Cidade')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Adicionar em outro servidor/ }).getAttribute('href')).toBe(bot.inviteUrl);
    expect(screen.getByRole('link', { name: 'Configurar Cidade' }).getAttribute('href')).toBe('/dashboard/5');
  });

  it('leaves a server only after confirmation', async () => {
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Sair de Cidade' }));
    expect(manage).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Sair de Cidade' }));
    await waitFor(() => expect(manage).toHaveBeenCalledWith('1', 'leave', { guildId: '5' }));
  });

  it('sends only what changed in the profile', async () => {
    open();
    fireEvent.change(await screen.findByLabelText('Tags'), { target: { value: 'rp, , cidade' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remover foto' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar perfil' }));
    await waitFor(() => expect(manage).toHaveBeenCalledWith('1', 'profile', { avatar: null, tags: ['rp', 'cidade'] }));
    expect(await screen.findByText('Perfil atualizado.')).toBeTruthy();
  });

  it('turns a second active activity into a carousel, each with its own time', async () => {
    open();
    expect(await screen.findByText(/ela fica fixa/)).toBeTruthy();
    expect(screen.queryByLabelText('Tempo da atividade 1')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar atividade' }));
    fireEvent.change(screen.getByLabelText('Texto da atividade 2'), { target: { value: 'discord.gg/alfa' } });
    expect(screen.getByText(/^2 ativas/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar status' }));
    await waitFor(() => expect(manage).toHaveBeenCalledWith('1', 'presence', { status: 'online', activities: [
      { type: 'watching', text: 'a cidade', active: true, seconds: 60 }, { type: 'custom', text: 'discord.gg/alfa', active: true, seconds: 30 }] }));
  });

  it('keeps the edits when Discord refuses them', async () => {
    manage.mockRejectedValue(new DashboardApiError(422, 'RATE_LIMITED', 'Espere um pouco.'));
    open();
    fireEvent.change(await screen.findByLabelText('Nome'), { target: { value: 'Novo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar perfil' }));
    expect(await screen.findByText('Espere um pouco.')).toBeTruthy();
    expect((screen.getByLabelText('Nome') as HTMLInputElement).value).toBe('Novo');
  });
});
