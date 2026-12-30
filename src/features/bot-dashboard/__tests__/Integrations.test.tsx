// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dashboardApi, type Integration, type IntegrationsState } from '../api';
import { IntegrationsSection } from '../Integrations';
import { fakeContext, renderSection } from './context';

const item: Integration = {
  id: 'i1', name: 'FiveM', enabled: true, scopes: ['guild:read'], allowedRoleIds: [], allowedChannelIds: [], ratePerMinute: 60, dailyQuota: 5000, requestsToday: 12,
  keys: [{ id: 'aaaaaaaaaaaaaaaa', status: 'active', createdAt: '2026-12-01T12:00:00Z', expiresAt: null, lastUsedAt: null }],
  webhooks: [{ id: 'w1', url: 'https://example.com/h', events: ['member.joined'], enabled: true }],
};
const state = (extra: Partial<IntegrationsState> = {}): IntegrationsState => ({
  apiEnabled: true, scopes: { 'guild:read': 'Ver o servidor', 'roles:write': 'Dar e tirar cargos' }, events: { 'member.joined': 'Alguém entrou' }, integrations: [item], ...extra,
});
const change = vi.spyOn(dashboardApi, 'changeIntegration');
const list = vi.spyOn(dashboardApi, 'integrations');
const history = vi.spyOn(dashboardApi, 'integrationHistory');

beforeEach(() => { change.mockReset().mockResolvedValue({}); list.mockReset().mockResolvedValue(state()); history.mockReset(); });
afterEach(cleanup);

describe('integrações no painel', () => {
  it('não busca nada para quem é só delegado', () => {
    const context = fakeContext();
    context.data.guild.canManageAccess = false;
    renderSection(<IntegrationsSection />, context);
    expect(screen.getByText(/Só o dono do servidor/)).toBeTruthy();
    expect(list).not.toHaveBeenCalled();
  });

  it('cria uma integração com os cargos liberados', async () => {
    list.mockResolvedValue(state({ integrations: [], apiEnabled: false }));
    renderSection(<IntegrationsSection />);
    expect(await screen.findByText(/A API ainda não está aberta/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Nova integração' }));
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Site' } });
    expect(screen.queryByText('Cargos que ela pode dar e tirar')).toBeNull();
    fireEvent.click(screen.getByLabelText(/Dar e tirar cargos/));
    fireEvent.click(screen.getByRole('button', { name: /Adicionar cargo/ }));
    fireEvent.click(screen.getByRole('option', { name: /Moderador/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Criar integração' }));
    await waitFor(() => expect(change).toHaveBeenCalledWith('g1', 'save', {
      id: undefined, name: 'Site', enabled: true, scopes: ['roles:write'], allowedRoleIds: ['r1'], allowedChannelIds: [], ratePerMinute: 60, dailyQuota: 5000,
    }));
  });

  it('mostra a chave nova uma vez e pede confirmação para revogar', async () => {
    change.mockResolvedValueOnce({ key: 'bbk_nova' });
    renderSection(<IntegrationsSection />);
    fireEvent.click(await screen.findByRole('button', { name: 'Configurar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Criar chave' }));
    expect((await screen.findByLabelText('Chave da API') as HTMLInputElement).value).toBe('bbk_nova');
    expect(change).toHaveBeenLastCalledWith('g1', 'key-create', { integrationId: 'i1', expiresInDays: 90 });
    fireEvent.click(await screen.findByRole('button', { name: 'Já guardei' }));
    expect(screen.queryByDisplayValue('bbk_nova')).toBeNull();

    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Revogar' }));
    expect(change).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Revogar' }));
    await waitFor(() => expect(change).toHaveBeenLastCalledWith('g1', 'key-revoke', { id: 'aaaaaaaaaaaaaaaa' }));
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it('mostra o erro do webhook sem perder o que foi digitado, e reenvia um aviso', async () => {
    change.mockRejectedValueOnce(new Error('endereço recusado'));
    history.mockResolvedValue({ requests: [], usage: [{ day: '2026-12-30', requests: 7 }], deliveries: [
      { id: '9', webhookId: 'w1', eventType: 'member.joined', status: 'failed', attempts: 7, lastStatus: 500, lastError: 'http_error', nextAttemptAt: '2026-12-30T12:00:00Z', createdAt: '2026-12-30T12:00:00Z' }] });
    renderSection(<IntegrationsSection />);
    fireEvent.click(await screen.findByRole('button', { name: 'Configurar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Novo webhook' }));
    const form = within(screen.getByRole('region', { name: 'Webhooks' }));
    fireEvent.change(form.getByLabelText('Endereço'), { target: { value: 'https://10.0.0.1/' } });
    fireEvent.click(form.getByLabelText(/Alguém entrou/));
    fireEvent.click(form.getByRole('button', { name: 'Salvar webhook' }));
    expect(await screen.findByText('Endereço recusado')).toBeTruthy();
    expect((form.getByLabelText('Endereço') as HTMLInputElement).value).toBe('https://10.0.0.1/');

    fireEvent.click(screen.getByRole('button', { name: 'Ver histórico' }));
    expect(await screen.findByText('desistiu (500): o destino recusou')).toBeTruthy();
    expect(screen.getByText('30/12/2026')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Reenviar member.joined/ }));
    await waitFor(() => expect(change).toHaveBeenLastCalledWith('g1', 'redeliver', { id: '9' }));
  });
});
