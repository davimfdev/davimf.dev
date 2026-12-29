// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { DashboardApiError } from '../api';
import { ConfigCard } from '../ConfigCard';
import type { MapField } from '../sections/fields';
import { fakeContext, renderSection } from './context';

afterEach(cleanup);

const fields: MapField[] = [
  { key: 'log', label: 'Canal', kind: 'channel', column: 'channels' },
  { key: 'on', label: 'Ativo', kind: 'boolean', column: 'toggles', fallback: true },
  { key: 'days', label: 'Dias', kind: 'number', column: 'settings' },
  { key: 'items', label: 'Itens', kind: 'lines', column: 'settings' },
  { key: 'who', label: 'Quem', kind: 'principals', column: 'settings', fallback: 'lider', keepEmpty: true },
];
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));

describe('ConfigCard', () => {
  it('shows the bot defaults and sends only what changed, per column', async () => {
    const ctx = fakeContext({ channels: { other: '9' }, settings: { days: 4, items: 'A\nB' } });
    renderSection(<ConfigCard title="X" fields={fields} />, ctx);
    expect((screen.getByLabelText('Ativo') as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('button', { name: 'Salvar alterações' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: /^Canal:/ }));
    expect(screen.queryByRole('option', { name: 'Call' })).toBeNull(); // só canal de texto
    fireEvent.click(screen.getByRole('option', { name: '#geral' }));
    fireEvent.change(screen.getByLabelText('Dias'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Itens'), { target: { value: ' A \n\nC\nC' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remover Líder' }));
    save();
    await screen.findByText('Alterações salvas.');
    expect(ctx.saveMap).toHaveBeenCalledTimes(2);
    expect(ctx.saveMap).toHaveBeenCalledWith('channels', { log: 'c1' });
    // Vazio volta ao padrão, menos onde "ninguém" é uma escolha.
    expect(ctx.saveMap).toHaveBeenCalledWith('settings', { days: undefined, items: 'A\nC', who: '' });
  });

  it('keeps the draft and names the field when the server refuses it', async () => {
    const ctx = fakeContext({}, { saveMap: vi.fn().mockRejectedValue(new DashboardApiError(422, 'OUT_OF_RANGE', 'o número está fora do limite.', 'days')) });
    renderSection(<ConfigCard title="X" fields={fields} />, ctx);
    fireEvent.change(screen.getByLabelText('Dias'), { target: { value: '5' } });
    save();
    expect(await screen.findByText('Dias: o número está fora do limite.')).toBeTruthy();
    expect((screen.getByLabelText('Dias') as HTMLInputElement).value).toBe('5');
  });
});
