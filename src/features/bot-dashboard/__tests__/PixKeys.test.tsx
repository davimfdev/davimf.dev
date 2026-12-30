// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import BotConfig from '../../../pages/BotConfig';
import { dashboardApi, DashboardApiError } from '../api';
import { PixKeys } from '../PixKeys';

const key = { id: '3', type: 'EMAIL', value: 'ana@loja.com', name: 'Ana' };
const mine = JSON.stringify({ owner: false, people: [{ id: '1', name: 'Ana', seller: true, keys: [key] }] });
const all = JSON.stringify({ owner: true, people: [{ id: '1', name: 'Ana', seller: true, keys: [key] }, { id: '2', name: 'Bia', seller: true, keys: [] }, { id: '9', name: 'Ex', seller: false, keys: [{ ...key, id: '4', value: 'ex@loja.com' }] }] });

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('PixKeys', () => {
  it('lets a seller edit their key and keeps the form open when the bot refuses it', async () => {
    const runAction = vi.fn().mockResolvedValueOnce(mine).mockRejectedValueOnce(new Error('E-mail inválido.')).mockResolvedValue(mine);
    render(<PixKeys runAction={runAction} />);
    expect(await screen.findByRole('heading', { name: 'Suas chaves' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'nova' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('E-mail inválido.'));
    expect(runAction).toHaveBeenLastCalledWith('pix-save', { id: '3', value: 'nova', name: 'Ana' });
    expect((screen.getByLabelText('E-mail') as HTMLInputElement).value).toBe('nova');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Chave atualizada.'));
  });

  it('shows every seller to the owner and adds a key for the chosen one', async () => {
    const runAction = vi.fn().mockResolvedValue(all);
    render(<PixKeys runAction={runAction} />);
    expect(await screen.findByRole('heading', { name: 'Bia' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Adicionar chave' })).toHaveLength(2);
    fireEvent.click(screen.getAllByRole('button', { name: 'Adicionar chave' })[1]);
    fireEvent.change(screen.getByLabelText('CPF'), { target: { value: '529.982.247-25' } });
    fireEvent.change(screen.getByLabelText('Nome de quem recebe'), { target: { value: 'Bia' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(runAction).toHaveBeenLastCalledWith('pix-save', { userId: '2', type: 'CPF', value: '529.982.247-25', name: 'Bia' }));
  });

  it('connects Mercado Pago for the seller and never shows the key back', async () => {
    const connected = JSON.stringify({ owner: false, people: [{ id: '1', name: 'Ana', seller: true, keys: [key], mercadoPago: 'LOJA_ANA' }] });
    const runAction = vi.fn().mockResolvedValueOnce(mine).mockResolvedValue(connected);
    render(<PixKeys runAction={runAction} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Conectar' }));
    fireEvent.change(screen.getByLabelText('Access Token de produção'), { target: { value: 'APP_USR-1' } });
    fireEvent.submit(screen.getByLabelText('Access Token de produção').closest('form')!);
    expect(await screen.findByText(/Conectado em LOJA_ANA/)).toBeTruthy();
    expect(runAction).toHaveBeenLastCalledWith('mp-save', { userId: '1', service: 'mercadopago', token: 'APP_USR-1' });
    expect(screen.queryByLabelText('Access Token de produção')).toBeNull();
    expect(screen.queryByText('ana@loja.com')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Adicionar chave' })).toBeNull();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    fireEvent.click(screen.getByRole('button', { name: 'Copiar endereço' }));
    expect(await screen.findByRole('button', { name: 'Copiado' })).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/api/payments/webhooks/sellers`);
    vi.unstubAllGlobals();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Desconectar Mercado Pago' }));
    await waitFor(() => expect(runAction).toHaveBeenLastCalledWith('mp-delete', { userId: '1' }));
  });

  it('connects another service with its own fields and hides what it does not have', async () => {
    const answer = (more: object) => JSON.stringify({ owner: false, people: [{ id: '1', name: 'Ana', seller: true, keys: [], card: 0, cardFee: '0', ...more }] });
    const runAction = vi.fn().mockResolvedValueOnce(answer({ mercadoPago: null, service: null, maxInstallments: 0 }))
      .mockResolvedValue(answer({ mercadoPago: 'Conta conectada', service: 'misticpay', maxInstallments: 0 }));
    render(<PixKeys runAction={runAction} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Conectar' }));
    fireEvent.click(screen.getByRole('button', { name: /^Serviço: Mercado Pago/ }));
    fireEvent.click(screen.getByRole('option', { name: /^MisticPay/ }));
    fireEvent.change(screen.getByLabelText('Client ID'), { target: { value: 'pk_1 ' } });
    fireEvent.change(screen.getByLabelText('Client Secret'), { target: { value: 'sk_1' } });
    fireEvent.submit(screen.getByLabelText('Client ID').closest('form')!);
    expect(await screen.findByRole('button', { name: 'Desconectar MisticPay' })).toBeTruthy();
    expect(runAction).toHaveBeenLastCalledWith('mp-save', { userId: '1', service: 'misticpay', token: 'pk_1:sk_1' });
    expect(screen.queryByText('O que o cliente pode usar')).toBeNull();
    expect(screen.queryByText('Avisos de pagamento')).toBeNull();
  });

  it('lets a connected seller choose to take cards', async () => {
    const person = { id: '1', name: 'Ana', seller: true, keys: [], mercadoPago: 'LOJA_ANA' };
    const answer = (card: number) => JSON.stringify({ owner: false, people: [{ ...person, card, cardFee: '0' }] });
    const runAction = vi.fn().mockResolvedValueOnce(answer(0)).mockResolvedValue(answer(3));
    render(<PixKeys runAction={runAction} />);
    fireEvent.click(await screen.findByRole('button', { name: 'O que o cliente pode usar: Só Pix' }));
    fireEvent.click(screen.getByRole('option', { name: 'Pix e cartão em até 3x' }));
    expect(await screen.findByRole('button', { name: 'O que o cliente pode usar: Pix e cartão em até 3x' })).toBeTruthy();
    expect(runAction).toHaveBeenLastCalledWith('mp-card', { userId: '1', max: '3' });
    const fee = screen.getByLabelText('Taxa do cartão repassada ao cliente (%)');
    fireEvent.change(fee, { target: { value: '40' } });
    expect((screen.getByRole('button', { name: 'Salvar' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(fee, { target: { value: '4,98' } });
    expect(screen.getByText(/sai por R\$\s105,25 no cartão/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(runAction).toHaveBeenLastCalledWith('mp-fee', { userId: '1', fee: '4,98' }));
  });

  it('opens only the Pix page for a seller without access to the settings', async () => {
    vi.spyOn(dashboardApi, 'config').mockRejectedValue(new DashboardApiError(403, 'ACCESS_DENIED', 'x'));
    const createAction = vi.spyOn(dashboardApi, 'createAction').mockResolvedValue({ id: '7' });
    vi.spyOn(dashboardApi, 'action').mockResolvedValue({ status: 'done', result: mine });
    const at = (path: string) => render(<MemoryRouter initialEntries={[path]}><Routes>
      <Route path="/dashboard" element={<p>lista de servidores</p>} /><Route path="/dashboard/:guildId/*" element={<BotConfig />} /></Routes></MemoryRouter>);
    at('/dashboard/g1/pix');
    expect(await screen.findByText('ana@loja.com')).toBeTruthy();
    expect(createAction).toHaveBeenCalledWith('g1', 'pix', {});
    expect(screen.queryByRole('navigation')).toBeNull();
    cleanup();
    at('/dashboard/g1/roles');
    expect(await screen.findByText('lista de servidores')).toBeTruthy();
  });
});
