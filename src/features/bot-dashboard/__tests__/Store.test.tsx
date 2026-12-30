// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProductsSection } from '../Products';
import { RevenueSection } from '../Revenue';
import { StoreSection } from '../Store';

const ana = { id: '100000000000000010', name: 'Ana', account: 'Asaas' };
const state = (extra = {}) => JSON.stringify({ seller: null, receivers: [ana], coupons: [], selling: 0, ...extra });
const show = (section: ReactNode, runAction: unknown) => render(<MemoryRouter><Routes><Route element={<Outlet context={{ runAction, channels: [], roles: [{ id: '700000000000000000', name: 'VIP' }] }} />}><Route path="/" element={section} /></Route></Routes></MemoryRouter>);

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('store on the site', () => {
  it('picks who receives and manages coupons', async () => {
    const coupon = { code: 'NATAL10', value: '10%', uses: 1, maxUses: 5 };
    const runAction = vi.fn().mockResolvedValueOnce(state()).mockResolvedValueOnce(state({ seller: ana })).mockRejectedValueOnce(new Error('Desconto inválido.')).mockResolvedValueOnce(state({ coupons: [coupon] })).mockResolvedValue(state());
    show(<StoreSection />, runAction);
    fireEvent.click(await screen.findByRole('button', { name: /Conta que recebe/ }));
    fireEvent.click(screen.getByRole('option', { name: 'Ana · Asaas' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await screen.findByText('Conta escolhida.');
    expect(runAction).toHaveBeenLastCalledWith('store-receiver', { userId: ana.id });

    fireEvent.change(screen.getByLabelText('Código'), { target: { value: 'NATAL10' } });
    fireEvent.change(screen.getByLabelText('Desconto'), { target: { value: '10%' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar cupom' }));
    await screen.findByText('Desconto inválido.');
    expect((screen.getByLabelText('Código') as HTMLInputElement).value).toBe('NATAL10');
    fireEvent.click(screen.getByRole('button', { name: 'Criar cupom' }));
    await screen.findByText('10% de desconto · 1 de 5 usos');
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Apagar NATAL10' }));
    await waitFor(() => expect(runAction).toHaveBeenLastCalledWith('store-coupon-delete', { code: 'NATAL10' }));
  });

  it('sends new keys of a product and hides the store on an older bot', async () => {
    const product = { id: 'aaaaaaaaaaaa', name: 'Conta', description: '', priceCents: 1000, store: { on: false, delivery: 'keys', stock: null, keys: 2, hasContent: false } };
    const old = { ...product, id: 'bbbbbbbbbbbb', name: 'Antigo', store: undefined };
    const catalog = (products: unknown[]) => JSON.stringify({ limit: 25, categories: [{ id: 'cccccccccccc', name: 'Contas', products }] });
    const runAction = vi.fn().mockResolvedValueOnce(catalog([product, old])).mockResolvedValue(catalog([{ ...product, store: { ...product.store, on: true, keys: 0 } }]));
    show(<ProductsSection />, runAction);
    expect(within(await screen.findByRole('article', { name: 'Antigo' })).queryByRole('button', { name: 'Loja' })).toBeNull();
    fireEvent.click(within(screen.getByRole('article', { name: 'Conta' })).getByRole('button', { name: 'Loja' }));
    fireEvent.click(screen.getByLabelText(/^Vender na loja/));
    fireEvent.change(screen.getByLabelText(/^Adicionar chaves/), { target: { value: 'a\nb' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await screen.findByText('Na loja · esgotado');
    expect(runAction).toHaveBeenLastCalledWith('catalog-store', { id: product.id, inStore: '1', delivery: 'keys', stock: '', content: 'a\nb', roleId: '' });
  });

  it('adds a variation that gives a role', async () => {
    const store = { on: true, delivery: 'manual', stock: null, keys: 0, hasContent: false, roleId: null };
    const month = { id: 'bbbbbbbbbbbb', name: '1 mês', description: '', priceCents: 2000, store };
    const catalog = (variants: unknown[]) => JSON.stringify({ limit: 25, categories: [{ id: 'cccccccccccc', name: 'VIP', products: [{ ...month, id: 'aaaaaaaaaaaa', name: 'VIP', variants }] }] });
    const runAction = vi.fn().mockResolvedValueOnce(catalog([])).mockResolvedValue(catalog([month]));
    show(<ProductsSection />, runAction);
    fireEvent.click(await screen.findByRole('button', { name: 'Variação' }));
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: '1 mês' } });
    fireEvent.change(screen.getByLabelText('Preço (R$)'), { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    const variant = within(await screen.findByRole('group', { name: 'VIP 1 mês' }));
    expect(runAction).toHaveBeenLastCalledWith('catalog-product', { parentId: 'aaaaaaaaaaaa', name: '1 mês', price: '20', description: '' });
    fireEvent.click(variant.getByRole('button', { name: 'Entrega' }));
    expect(variant.queryByLabelText(/^Vender na loja/)).toBeNull();
    fireEvent.click(variant.getByRole('button', { name: /^Entrega depois/ }));
    fireEvent.click(screen.getByRole('option', { name: 'Só o cargo do Discord' }));
    fireEvent.click(variant.getByRole('button', { name: /^Cargo que/ }));
    fireEvent.click(screen.getByRole('option', { name: 'VIP' }));
    fireEvent.click(variant.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(runAction).toHaveBeenLastCalledWith('catalog-store', { id: month.id, inStore: '1', delivery: 'role', stock: '', content: '', roleId: '700000000000000000' }));
  });

  it('shows the revenue and asks for another period', async () => {
    const report = { totalCents: 7500, count: 3, averageCents: 2500, discountCents: 0, days: [{ day: '2026-12-29', cents: 0 }, { day: '2026-12-30', cents: 7500 }], sellers: [{ name: 'Ana', cents: 7500 }], products: [] };
    const runAction = vi.fn().mockResolvedValueOnce(JSON.stringify(report)).mockResolvedValue(JSON.stringify({ ...report, totalCents: 0, count: 0, sellers: [] }));
    show(<RevenueSection />, runAction);
    expect(await screen.findByText(/Melhor dia, 30\/12/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '7 dias' }));
    await screen.findByText('Nenhuma venda confirmada neste período.');
    expect(runAction).toHaveBeenLastCalledWith('store-report', { days: '7' });
  });
});
