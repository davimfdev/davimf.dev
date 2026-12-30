// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { EconomySection } from '../sections/CommunitySections';
import { TicketsSection } from '../sections/ServiceSections';
import { fakeContext, renderSection } from './context';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const withItems = (collections: Record<string, unknown[]>) => {
  const ctx = fakeContext();
  return { ...ctx, data: { ...ctx.data, collections } };
};
const choose = (field: RegExp, option: string) => { fireEvent.click(screen.getByRole('button', { name: field })); fireEvent.click(screen.getByRole('option', { name: option })); };

describe('CollectionEditor', () => {
  it('creates a ticket category with the columns the database expects', async () => {
    const ctx = withItems({});
    renderSection(<TicketsSection />, ctx);
    fireEvent.click(screen.getAllByRole('button', { name: 'Adicionar' })[0]);
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Suporte' } });
    fireEvent.change(screen.getByLabelText('Prazo da primeira resposta: quantidade'), { target: { value: '2' } });
    choose(/^Categoria do Discord:/, 'Atendimento');
    choose(/^Cargos que atendem:/, 'Moderador');
    fireEvent.click(screen.getByRole('button', { name: 'Criar' }));
    expect(await screen.findByText('Item criado.')).toBeTruthy();
    expect(ctx.mutateCollection).toHaveBeenCalledWith('ticket-categories', 'POST',
      { name: 'Suporte', emoji: '', discord_category_id: 'k1', staff_role_ids: ['r1'], description: '',
        first_response_minutes: 120, resolution_minutes: '', form_questions: '', auto_assign: false });
  });

  it('edits a shop item, showing only the fields of its type', async () => {
    const ctx = withItems({ shopItems: [{ id: '7', type: 'ROLE_TEMP', role_id: 'r1', name: 'VIP', price: '1000', duration_s: '604800', guild_id: 'g1' }] });
    renderSection(<EconomySection />, ctx);
    expect(screen.getByText('1.000 moedas · Moderador · 7 dias')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    expect((screen.getByLabelText('Por quanto tempo: quantidade') as HTMLInputElement).value).toBe('7');
    choose(/^Tipo:/, 'Outro (a equipe entrega)');
    expect(screen.queryByLabelText('Por quanto tempo: quantidade')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Cargo à venda/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Item atualizado.')).toBeTruthy();
    expect(ctx.mutateCollection).toHaveBeenCalledWith('shop-items', 'PATCH', expect.objectContaining({ type: 'CUSTOM', name: 'VIP' }), '7');
  });

  it('deletes only after confirming', () => {
    const ctx = withItems({ shopItems: [{ id: '7', type: 'CUSTOM', name: 'Item', price: 1 }] });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderSection(<EconomySection />, ctx);
    fireEvent.click(screen.getByRole('button', { name: 'Excluir Item' }));
    expect(ctx.mutateCollection).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Excluir Item' }));
    expect(ctx.mutateCollection).toHaveBeenCalledWith('shop-items', 'DELETE', {}, '7');
  });
});
