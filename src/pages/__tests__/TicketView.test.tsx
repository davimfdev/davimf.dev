// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import TicketView from '../TicketView';

const message = { authorName: 'Ana', avatarUrl: '', timestampMillis: 0, content: '', bot: false, edited: false };
const transcript = {
  categoryLabel: 'Exclusivas', openerName: 'Ana', openedAt: '', closedByName: 'Ana', closedAt: '', closeReason: null,
  messages: [{ ...message, attachments: ['image.png'], vault: 'g.c.m.s' }, { ...message, attachments: ['perdido.png'] }],
};
vi.mock('../../lib/ticketCrypto', () => ({ decryptBundle: async () => JSON.stringify(transcript) }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('mostra os arquivos do cofre sem clique e deixa tentar de novo quando o bot não responde', async () => {
  const answers = [
    Response.json({ guildName: 'Loja', channelName: 'jenni' }),
    Response.json({ error: 'O bot não respondeu.' }, { status: 504 }),
    Response.json({ urls: ['https://cdn.discordapp.com/a/image.png?ex=1'] }),
  ];
  const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => answers.shift()!);
  vi.stubGlobal('fetch', fetchMock);
  render(<MemoryRouter initialEntries={['/t/1']}><Routes><Route path="/t/:id" element={<TicketView />} /></Routes></MemoryRouter>);

  fireEvent.click(await screen.findByRole('button', { name: 'Desbloquear' }));
  expect((await screen.findByRole('alert')).textContent).toBe('O bot não respondeu.');
  expect(screen.getByText('sem cópia no cofre')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
  expect((await screen.findByRole('img', { name: 'image.png' })).getAttribute('src')).toContain('cdn.discordapp.com');
  expect(fetchMock.mock.calls[2][0]).toBe('/api/ticket-files');
  expect(fetchMock.mock.calls[2][1]?.body).toBe(JSON.stringify({ ref: 'g.c.m.s' }));
});
