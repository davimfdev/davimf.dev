// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProductsSection } from '../Products';

const adder = { id: 'aaaaaaaaaaaa', name: 'Adder', description: 'Azul', priceCents: 150000 };
const cars = { id: 'cccccccccccc', name: 'Carros', products: [adder] };
const json = (categories: unknown[]) => JSON.stringify({ limit: 25, categories });
const show = (runAction: unknown) => render(<MemoryRouter><Routes><Route element={<Outlet context={{ runAction }} />}><Route path="/" element={<ProductsSection />} /></Route></Routes></MemoryRouter>);

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('ProductsSection', () => {
  it('goes from an empty catalog to a category with a product', async () => {
    const runAction = vi.fn().mockResolvedValueOnce(json([])).mockResolvedValueOnce(json([{ ...cars, products: [] }])).mockResolvedValue(json([cars]));
    show(runAction);
    fireEvent.change(await screen.findByLabelText('Nome da categoria'), { target: { value: ' Carros ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar categoria' }));
    const card = within(await screen.findByRole('region', { name: 'Carros' }));
    expect(runAction).toHaveBeenLastCalledWith('catalog-category', { name: 'Carros' });
    expect((screen.getByLabelText('Nome da categoria') as HTMLInputElement).value).toBe('');

    fireEvent.click(card.getByRole('button', { name: 'Adicionar produto' }));
    fireEvent.change(card.getByLabelText('Nome'), { target: { value: 'Adder' } });
    fireEvent.change(card.getByLabelText('Preço (R$)'), { target: { value: '1500' } });
    fireEvent.click(card.getByRole('button', { name: 'Salvar' }));
    await card.findByText('R$ 1.500,00 · Azul');
    expect(runAction).toHaveBeenLastCalledWith('catalog-product', { categoryId: cars.id, name: 'Adder', price: '1500', description: '' });
  });

  it('edits a product and keeps what was typed when the bot refuses the price', async () => {
    const runAction = vi.fn().mockResolvedValueOnce(json([cars])).mockRejectedValue(new Error('Preço inválido.'));
    show(runAction);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    const price = screen.getByLabelText('Preço (R$)') as HTMLInputElement;
    expect(price.value).toBe('1.500,00');
    fireEvent.change(price, { target: { value: 'caro' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Preço inválido.')).toBeTruthy();
    expect(runAction).toHaveBeenLastCalledWith('catalog-product', { id: adder.id, name: 'Adder', price: 'caro', description: 'Azul' });
    expect(price.value).toBe('caro');
  });

  it('deletes a category only after confirming that its products go too', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    const runAction = vi.fn().mockResolvedValueOnce(json([cars])).mockResolvedValue(json([]));
    show(runAction);
    const remove = await screen.findByRole('button', { name: 'Excluir categoria' });
    fireEvent.click(remove);
    expect(confirm.mock.calls[0][0]).toContain('e os produtos dela (1)');
    expect(runAction).toHaveBeenCalledTimes(1);
    fireEvent.click(remove);
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Carros' })).toBeNull());
    expect(runAction).toHaveBeenLastCalledWith('catalog-category-delete', { id: cars.id });
  });
});
