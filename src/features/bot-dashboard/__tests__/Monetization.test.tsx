// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { GuildConfigResponse } from '../api';
import { MonetizationSection } from '../Monetization';
import { ProductsSection } from '../Products';
import { fakeContext, renderSection } from './context';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const ana = { id: '100000000000000010', name: 'Ana' };
const day = 86_400_000;
const sold = { user: ana, name: 'VIP Ouro', quantity: 1, order: 'ab12', cents: 1990, type: 'renewal', status: 'active', attention: false, createdAt: Date.now() };

it('shows who has what, what is ending and what needs a person', async () => {
  const state = {
    active: [{ user: { id: '2', name: 'Bia' }, name: 'VIP Prata', kind: 'vip', granted: true }, { id: 1, user: ana, name: 'VIP Ouro', kind: 'vip', expiresAt: Date.now() + 2 * day, subscribed: true }],
    history: [{ ...sold, id: 2, status: 'failed', attention: true, problem: 'A pessoa não está mais no servidor.' }, { ...sold, id: 1 }],
  };
  const runAction = vi.fn().mockResolvedValue(JSON.stringify(state));
  renderSection(<MonetizationSection />, fakeContext({}, { runAction }));
  const figures = await screen.findByRole('region', { name: 'Resumo' });
  expect(within(figures).getAllByRole('definition').map((item) => item.textContent)).toEqual(['2', '1', '1', '1']);
  const now = within(screen.getByRole('region', { name: 'Quem tem agora' })).getAllByRole('article');
  expect(now[0].textContent).toContain('assinatura');
  expect(now[1].textContent).toContain('dado pela equipe');
  expect(within(now[1]).queryByRole('button')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
  await waitFor(() => expect(runAction).toHaveBeenLastCalledWith('benefit-retry', { id: '2' }));
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  const remove = await screen.findByRole('button', { name: 'Retirar VIP Ouro de Ana' });
  await waitFor(() => expect((remove as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(remove);
  expect(runAction).toHaveBeenCalledTimes(2);
  confirm.mockReturnValue(true);
  fireEvent.click(remove);
  await waitFor(() => expect(runAction).toHaveBeenLastCalledWith('benefit-revoke', { id: '1' }));
});

it('puts a VIP plan on sale and only offers a subscription for a period that can repeat', async () => {
  const store = { on: true, delivery: 'manual', stock: null, keys: 0, hasContent: false, benefit: null };
  const catalog = { limit: 25, equipment: [], categories: [{ id: 'cccccccccccc', name: 'VIP', products: [{ id: 'aaaaaaaaaaaa', name: 'Ouro', description: '', priceCents: 1990, store }] }] };
  const runAction = vi.fn().mockResolvedValue(JSON.stringify(catalog));
  const context = fakeContext({}, { runAction });
  context.data = { ...context.data, collections: { vipPlans: [{ id: 'p1', name: 'Plano Ouro' }] } } as unknown as GuildConfigResponse;
  renderSection(<ProductsSection />, context);
  const choose = (field: RegExp, option: string) => { fireEvent.click(screen.getByRole('button', { name: field })); fireEvent.click(screen.getByRole('option', { name: option })); };
  fireEvent.click(await screen.findByRole('button', { name: 'Loja' }));
  choose(/^Entrega depois/, 'O bot dá um benefício');
  const save = screen.getByRole('button', { name: 'Salvar' }) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  choose(/^Plano/, 'Plano Ouro');
  const recurring = screen.getByLabelText(/^Aceitar assinatura/) as HTMLInputElement;
  fireEvent.change(screen.getByLabelText('Duração em dias'), { target: { value: '45' } });
  expect(recurring.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('Duração em dias'), { target: { value: '30' } });
  fireEvent.click(recurring);
  fireEvent.click(save);
  await waitFor(() => expect(runAction).toHaveBeenLastCalledWith('catalog-store', {
    id: 'aaaaaaaaaaaa', inStore: '1', delivery: 'benefit', stock: '', content: '', roleId: '', kind: 'vip', ref: 'p1', from: '', days: '30', amount: '', recurring: '1',
  }));
});
