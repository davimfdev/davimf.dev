// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { hexToHsv, hsvToHex, parseHex } from '../ColorField';
import { ConfigCard } from '../ConfigCard';
import { configFields } from '../sections/fields';
import { fakeContext, renderSection } from './context';

afterEach(cleanup);

describe('ColorField', () => {
  it('reads what people type and converts both ways without changing the color', () => {
    expect([' #5865f2 ', '5865F2', '#58f', '58', 'azul', '#5865F2A'].map(parseHex)).toEqual(['#5865F2', '#5865F2', '#5588FF', null, null, null]);
    for (const hex of ['#5865F2', '#000000', '#FFFFFF', '#808080', '#FF0000', '#00FF01', '#0100FF', '#FE00FF', '#2B2D31']) expect(hsvToHex(hexToHsv(hex))).toBe(hex);
  });

  it('saves a typed code, and gives up on an unfinished one', async () => {
    const context = fakeContext();
    renderSection(<ConfigCard title="Aparência" fields={configFields.look} />, context);
    const input = screen.getByLabelText('Cor das mensagens: código hex') as HTMLInputElement;
    const type = (value: string) => fireEvent.change(input, { target: { value } });
    type('#12');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    fireEvent.blur(input);
    expect(input.value).toBe('#5865F2');
    type('#abc');
    fireEvent.blur(input);
    expect(input.value).toBe('#AABBCC');
    type('ff8800');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));
    await waitFor(() => expect(context.saveMap).toHaveBeenCalledWith('settings', { 'embed-color': '#FF8800' }));
  });

  it('keeps the hue while the color is black', () => {
    renderSection(<ConfigCard title="Aparência" fields={configFields.look} />, fakeContext({ settings: { 'embed-color': '#000000' } }));
    fireEvent.click(screen.getByRole('button', { name: 'Cor das mensagens: abrir seletor' }));
    fireEvent.change(screen.getByLabelText('Matiz'), { target: { value: '120' } });
    expect((screen.getByLabelText('Matiz') as HTMLInputElement).value).toBe('120');
    const area = screen.getByRole('slider', { name: 'Saturação e brilho' });
    for (let i = 0; i < 10; i++) { fireEvent.keyDown(area, { key: 'ArrowUp', shiftKey: true }); fireEvent.keyDown(area, { key: 'ArrowRight', shiftKey: true }); }
    expect((screen.getByLabelText('Cor das mensagens: código hex') as HTMLInputElement).value).toBe('#00FF00');
  });
});
