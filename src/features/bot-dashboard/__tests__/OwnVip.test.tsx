// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import BotConfig from '../../../pages/BotConfig';
import { dashboardApi, DashboardApiError } from '../api';
import { OwnVip } from '../OwnVip';

const base = { plan: 'VIP Ouro', expiresAt: null, reveal: false, call: { name: 'Sala' }, role: { name: 'Ana', color: '', icon: '💎' }, access: [{ id: '2', name: 'Bia' }] };
const json = (change = {}) => JSON.stringify({ ...base, ...change });

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('OwnVip', () => {
  it('renames the call and keeps what was typed while Discord holds the change', async () => {
    const runAction = vi.fn().mockResolvedValueOnce(json()).mockResolvedValue(json({ note: 'Entra sozinha em até 10 minutos.' }));
    render(<OwnVip runAction={runAction} />);
    const card = within(await screen.findByRole('region', { name: 'Sua call' }));
    fireEvent.change(card.getByLabelText('Nome'), { target: { value: 'Sala da Ana' } });
    fireEvent.click(card.getByRole('button', { name: 'Salvar nome' }));
    await waitFor(() => expect(card.getByRole('status').textContent).toBe('Entra sozinha em até 10 minutos.'));
    expect(runAction).toHaveBeenLastCalledWith('vip-call', { name: 'Sala da Ana' });
    expect((card.getByLabelText('Nome') as HTMLInputElement).value).toBe('Sala da Ana');
  });

  it('saves the role as edited and shows the refusal beside the form', async () => {
    const runAction = vi.fn().mockResolvedValueOnce(json()).mockRejectedValue(new Error('Não achei esse emoji.'));
    render(<OwnVip runAction={runAction} />);
    const card = within(await screen.findByRole('region', { name: 'Seu cargo' }));
    fireEvent.change(card.getByLabelText('Emoji'), { target: { value: 'nada' } });
    fireEvent.click(card.getByRole('button', { name: 'Salvar cargo' }));
    await waitFor(() => expect(card.getByRole('status').textContent).toBe('Não achei esse emoji.'));
    expect(runAction).toHaveBeenLastCalledWith('vip-role', { name: 'Ana', color: '', emoji: 'nada' });
  });

  it('shows only what the plan gives', async () => {
    render(<OwnVip runAction={vi.fn().mockResolvedValue(json({ role: null }))} />);
    expect(await screen.findByRole('region', { name: 'Sua call' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Seu cargo' })).toBeNull();
  });

  it('invites someone found by name and removes a guest', async () => {
    const runAction = vi.fn(async (kind: string) => kind === 'vip-search' ? JSON.stringify([{ id: '2', name: 'Bia', username: 'bia' }, { id: '3', name: 'Caio', username: 'caio' }]) : json());
    render(<OwnVip runAction={runAction} />);
    const card = within(await screen.findByRole('region', { name: 'Convidados' }));
    fireEvent.change(card.getByLabelText('Buscar pessoa para convidar'), { target: { value: 'a' } });
    fireEvent.click(card.getByRole('button', { name: 'Buscar' }));
    fireEvent.click(await card.findByRole('button', { name: 'Convidar Caio' }));
    expect(card.queryByRole('button', { name: 'Convidar Bia' })).toBeNull();
    await waitFor(() => expect(runAction).toHaveBeenLastCalledWith('vip-access', { userId: '3', on: '1' }));
    await waitFor(() => expect((card.getByRole('button', { name: 'Remover Bia' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(card.getByRole('button', { name: 'Remover Bia' }));
    await waitFor(() => expect(runAction).toHaveBeenLastCalledWith('vip-access', { userId: '2', on: '0' }));
  });

  it('opens for a VIP without access to the settings', async () => {
    vi.spyOn(dashboardApi, 'config').mockRejectedValue(new DashboardApiError(403, 'ACCESS_DENIED', 'x'));
    vi.spyOn(dashboardApi, 'createAction').mockResolvedValue({ id: '7' });
    vi.spyOn(dashboardApi, 'action').mockResolvedValue({ status: 'done', result: json() });
    render(<MemoryRouter initialEntries={['/dashboard/g1/my-vip']}><Routes><Route path="/dashboard/:guildId/*" element={<BotConfig />} /></Routes></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Meu VIP' })).toBeTruthy();
    expect(await screen.findByRole('region', { name: 'Seu cargo' })).toBeTruthy();
    expect(screen.queryByRole('navigation')).toBeNull();
  });
});
