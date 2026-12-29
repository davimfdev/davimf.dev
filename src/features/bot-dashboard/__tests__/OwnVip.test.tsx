// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import BotConfig from '../../../pages/BotConfig';
import { dashboardApi, DashboardApiError } from '../api';
import { OwnVip } from '../OwnVip';

const base = { plan: 'VIP Ouro', expiresAt: null, reveal: false, call: { name: 'Sala' }, role: { name: 'Ana', color: '', icon: '💎' }, access: [{ id: '2', name: 'Bia' }] };
const json = (change = {}) => JSON.stringify({ ...base, ...change });
const nobody = JSON.stringify({ rows: [], total: 0, pageSize: 25 });
/** A primeira resposta abre a página; `then` responde às mudanças. */
const bot = (then: () => Promise<string>) => vi.fn(async (kind: string) => kind === 'vip-search' ? nobody : kind === 'vip' ? json() : then());

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('OwnVip', () => {
  it('renames the call and keeps what was typed while Discord holds the change', async () => {
    const runAction = bot(async () => json({ note: 'Entra sozinha em até 10 minutos.' }));
    render(<OwnVip runAction={runAction} />);
    const card = within(await screen.findByRole('region', { name: 'Sua call' }));
    fireEvent.change(card.getByLabelText('Nome'), { target: { value: 'Sala da Ana' } });
    fireEvent.click(card.getByRole('button', { name: 'Salvar nome' }));
    await waitFor(() => expect(card.getByRole('status').textContent).toBe('Entra sozinha em até 10 minutos.'));
    expect(runAction).toHaveBeenLastCalledWith('vip-call', { name: 'Sala da Ana' });
    expect((card.getByLabelText('Nome') as HTMLInputElement).value).toBe('Sala da Ana');
  });

  it('saves the role as edited and shows the refusal beside the form', async () => {
    const runAction = bot(async () => { throw new Error('Não achei esse emoji.'); });
    render(<OwnVip runAction={runAction} />);
    const card = within(await screen.findByRole('region', { name: 'Seu cargo' }));
    fireEvent.change(card.getByLabelText('Emoji'), { target: { value: 'nada' } });
    fireEvent.click(card.getByRole('button', { name: 'Salvar cargo' }));
    await waitFor(() => expect(card.getByRole('status').textContent).toBe('Não achei esse emoji.'));
    expect(runAction).toHaveBeenLastCalledWith('vip-role', { name: 'Ana', color: '', emoji: 'nada' });
  });

  it('shows only what the plan gives', async () => {
    render(<OwnVip runAction={vi.fn(async (kind: string) => kind === 'vip-search' ? nobody : json({ role: null }))} />);
    expect(await screen.findByRole('region', { name: 'Sua call' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Seu cargo' })).toBeNull();
  });

  it('lists people with a check for who has access, and the check gives or takes it', async () => {
    const people = { total: 60, pageSize: 25, rows: [{ id: '2', name: 'Bia', username: 'bia', avatar: 'b.png' }, { id: '3', name: 'Caio', username: 'caio', avatar: 'c.png' }] };
    let access = base.access;
    let refuse = false;
    const runAction = vi.fn(async (kind: string, payload: Record<string, string> = {}) => {
      if (kind === 'vip-search') return JSON.stringify(people);
      if (kind === 'vip-access') {
        if (refuse) throw new Error('Peça à equipe para subir o cargo do bot.');
        access = payload.on === '1' ? [...access, { id: payload.userId, name: 'Caio' }] : access.filter(({ id }) => id !== payload.userId);
      }
      return json({ access });
    });
    render(<OwnVip runAction={runAction} />);
    const card = within(await screen.findByRole('region', { name: 'Convidados' }));
    const check = (name: string) => card.getByRole('checkbox', { name }) as HTMLInputElement;
    await card.findByRole('checkbox', { name: 'Caio' });
    expect([check('Bia').checked, check('Caio').checked]).toEqual([true, false]);

    fireEvent.click(check('Caio'));
    expect(runAction).toHaveBeenLastCalledWith('vip-access', { userId: '3', on: '1' });
    await card.findByText('Caio agora tem acesso.');
    expect(check('Caio').checked).toBe(true);
    fireEvent.click(check('Bia'));
    await card.findByText('Bia não tem mais acesso.');
    expect(check('Bia').checked).toBe(false);
    refuse = true;
    fireEvent.click(check('Bia'));
    await card.findByText('Peça à equipe para subir o cargo do bot.');
    expect(check('Bia').checked).toBe(false);

    fireEvent.click(card.getByRole('button', { name: 'Próxima' }));
    await waitFor(() => expect(runAction).toHaveBeenLastCalledWith('vip-search', { query: '', page: '1' }));
    fireEvent.change(card.getByLabelText('Buscar pessoa'), { target: { value: 'ca' } });
    await waitFor(() => expect(runAction).toHaveBeenLastCalledWith('vip-search', { query: 'ca', page: '0' }), { timeout: 2000 });
  });

  it('marks everyone only after confirming, and follows the bot until it ends', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    const answers = [json(), json({ bulk: { text: 'Dando acesso a todos: 3 de 80.', running: true } }), json({ access: [...base.access, { id: '3', name: 'Caio' }], bulk: null })];
    const runAction = vi.fn(async (kind: string) => kind === 'vip-search' ? nobody : answers.shift()!);
    render(<OwnVip runAction={runAction} />);
    const card = within(await screen.findByRole('region', { name: 'Convidados' }));
    fireEvent.click(card.getByRole('button', { name: 'Marcar todos' }));
    expect(confirm.mock.calls[0][0]).toContain('Todas recebem o seu cargo.');
    expect(runAction).not.toHaveBeenCalledWith('vip-access-all', expect.anything());
    vi.useFakeTimers();
    try {
      fireEvent.click(card.getByRole('button', { name: 'Marcar todos' }));
      await vi.advanceTimersByTimeAsync(100);
      expect(runAction).toHaveBeenCalledWith('vip-access-all', { on: '1' });
      expect(card.getByText('Dando acesso a todos: 3 de 80.')).toBeTruthy();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(card.queryByText(/Dando acesso/)).toBeNull();
      const calls = runAction.mock.calls.length;
      await vi.advanceTimersByTimeAsync(30_000);
      expect(runAction.mock.calls.length).toBe(calls);
    } finally { vi.useRealTimers(); }
  });

  it('opens for a VIP without access to the settings', async () => {
    vi.spyOn(dashboardApi, 'config').mockRejectedValue(new DashboardApiError(403, 'ACCESS_DENIED', 'x'));
    vi.spyOn(dashboardApi, 'createAction').mockImplementation(async (_guild, kind) => ({ id: kind }));
    vi.spyOn(dashboardApi, 'action').mockImplementation(async (_guild, id) => ({ status: 'done', result: id === 'vip-search' ? nobody : json() }));
    render(<MemoryRouter initialEntries={['/dashboard/g1/my-vip']}><Routes><Route path="/dashboard/:guildId/*" element={<BotConfig />} /></Routes></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Meu VIP' })).toBeTruthy();
    expect(await screen.findByRole('region', { name: 'Seu cargo' })).toBeTruthy();
    expect(screen.queryByRole('navigation')).toBeNull();
  });
});
