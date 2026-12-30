// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommissionsSection } from '../Commissions';
import { CustomersSection } from '../Customers';
import { OrdersSection } from '../Orders';

const bia = { id: '100000000000000030', name: 'Bia' };
const row = { id: 'aaaaaaaaaaaa', items: ['1x VIP'], cents: 2000, at: 1767000000000, status: 'paid', delivery: 'manual', refundedCents: 0, disputed: false, buyer: bia };
const order = {
  ...row, seller: 'Ana', discountCents: 0, coupon: null, chargedCents: 2000, paidAt: 1767000000000, gateway: 'Asaas', feeCents: null, netCents: 2000, byHand: true, handedBy: null, nextTryAt: null,
  commission: null, canResend: true, canCheck: true, canRefund: true, canRecord: true, events: [{ at: 1767000000000, text: 'Pedido criado', by: null }], done: '',
};
const show = (section: ReactNode, runAction: unknown, at = '/') => render(<MemoryRouter initialEntries={[at]}><Routes><Route element={<Outlet context={{ runAction, channels: [], roles: [] }} />}><Route path="/" element={section} /></Route></Routes></MemoryRouter>);

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('orders on the site', () => {
  it('opens an order, marks it handed and refunds only after a confirmation', async () => {
    const runAction = vi.fn(async (kind: string) => JSON.stringify(kind === 'orders' ? { orders: [row], total: 11, pageSize: 10, toHand: 1, buyer: null }
      : kind === 'order-handed' ? { ...order, delivery: 'done', handedBy: 'Ana', done: 'Salvo.' } : kind === 'order-refund' ? { ...order, status: 'refunded', refundedCents: 2000, canRefund: false, canRecord: false, done: 'Devolvido.' } : order));
    show(<OrdersSection />, runAction);
    fireEvent.click(await screen.findByRole('button', { name: 'Para entregar à mão (1)' }));
    await waitFor(() => expect(runAction).toHaveBeenLastCalledWith('orders', { filter: 'manual', buyerId: '', page: '0' }));
    fireEvent.click(await screen.findByRole('button', { name: /1x VIP/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Marcar como entregue' }));
    await screen.findByText('Entregue à mão por');
    expect(runAction).toHaveBeenLastCalledWith('order-handed', { id: row.id, handed: '1' });

    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(screen.getByRole('button', { name: 'Devolver o dinheiro' }));
    expect(runAction).toHaveBeenLastCalledWith('order-handed', expect.anything());
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Devolver o dinheiro' }));
    await screen.findByText('Devolvido.');
    expect(runAction).toHaveBeenLastCalledWith('order-refund', { id: row.id });
    expect(screen.queryByRole('button', { name: 'Devolver o dinheiro' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Pedidos' }));
    await screen.findByText(/Página 1 de 2/);
  });

  it('saves what the team wrote about a customer', async () => {
    const runAction = vi.fn().mockResolvedValue(JSON.stringify({ ...bia, purchases: 1, spentCents: 2000, lastAt: null, contact: '', note: 'Boa' }));
    show(<CustomersSection />, runAction, `/?cliente=${bia.id}`);
    fireEvent.change(await screen.findByLabelText('Contato'), { target: { value: 'bia@x.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await screen.findByText('Cadastro salvo.');
    expect(runAction).toHaveBeenLastCalledWith('customer-save', { userId: bia.id, contact: 'bia@x.com', note: 'Boa' });
  });

  it('changes a percentage and marks the exact amount shown as paid', async () => {
    const seller = { id: '100000000000000010', name: 'Ana', percent: null, sales: 2, soldCents: 5000, earnedCents: 500, paidCents: 0, owedCents: 500 };
    const runAction = vi.fn().mockResolvedValue(JSON.stringify({ percent: '10', sellers: [seller] }));
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    show(<CommissionsSection />, runAction);
    fireEvent.click(await screen.findByRole('button', { name: /^Pagar/ }));
    await screen.findByText('Comissão marcada como paga.');
    expect(runAction).toHaveBeenLastCalledWith('commission-pay', { userId: seller.id, cents: '500' });
    fireEvent.click(screen.getByRole('button', { name: 'Porcentagem' }));
    fireEvent.change(screen.getByLabelText('Comissão de Ana (%)'), { target: { value: '7,5' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Salvar' })[1]);
    await waitFor(() => expect(runAction).toHaveBeenLastCalledWith('commission-rate', { percent: '7,5', userId: seller.id }));
  });
});
