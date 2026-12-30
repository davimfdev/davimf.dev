// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HelpDesk } from '../HelpDesk';
import { deadline, duration, NO_FILTERS, pickTickets, type Board, type TicketRow } from '../ticketDesk';

const NOW = Date.now();
const MIN = 60_000;
const row = (id: string, extra: Partial<TicketRow> = {}): TicketRow => ({
  id, categoryId: 'cat', category: 'Suporte', emoji: null, status: 'OPEN', client: { id: `9${id}`, name: `Cliente ${id}` }, agent: null, priority: 1,
  createdAt: NOW - 90 * MIN, firstResponseAt: null, state: 'novo', tags: [], channelId: '1', firstDueAt: null, resolveDueAt: null, lastAt: NOW, ...extra,
});
const board = (tickets: TicketRow[], extra: Partial<Board> = {}): Board => ({
  me: 'ana', available: false, tickets, tags: [{ id: 'vip', name: 'VIP' }], replies: [{ id: 'r1', name: 'Olá', body: 'Olá! Como posso ajudar?' }], ai: null,
  states: [{ id: 'novo', name: 'Novo' }, { id: 'ativo', name: 'Em atendimento' }],
  categories: [{ id: 'cat', name: 'Suporte', emoji: null, mine: true, agents: [{ id: 'ana', name: 'Ana' }, { id: 'caio', name: 'Caio' }] }, { id: 'vendas', name: 'Vendas', emoji: null, mine: false, agents: [] }], ...extra,
});
const details = (ticket: TicketRow, extra = {}) => ({ ticket, reason: 'Não recebi', messages: [{ id: 'm1', author: 'Cliente a', client: true, at: NOW, text: 'Oi' }], history: [], ...extra });
/** O bot de mentira: uma resposta por tipo de pedido; um Error vira recusa. */
const bot = (answers: Record<string, unknown>) => vi.fn(async (kind: string) => {
  const answer = answers[kind];
  if (answer instanceof Error) throw answer;
  return typeof answer === 'string' ? answer : JSON.stringify(answer);
});
const choose = async (label: string, option: string) => {
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(`^${label}`) }));
  fireEvent.click(await screen.findByRole('option', { name: option }));
};

beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('fila', () => {
  it('escreve tempos e prazos como a pessoa leria', () => {
    expect([10_000, 5 * MIN, 125 * MIN, 1440 * MIN, 1500 * MIN].map(duration)).toEqual(['menos de 1 min', '5 min', '2 h 5 min', '1 d', '1 d 1 h']);
    expect(deadline(row('a'), NOW)).toBeNull();
    expect(deadline(row('a', { firstDueAt: NOW - 5 * MIN, resolveDueAt: NOW + 60 * MIN }), NOW)).toMatchObject({ late: true, text: 'Responder: atrasado há 5 min' });
    expect(deadline(row('a', { firstDueAt: NOW - 5 * MIN, firstResponseAt: NOW, resolveDueAt: NOW + 60 * MIN }), NOW)).toMatchObject({ late: false, text: 'Resolver: faltam 1 h' });
  });

  it('põe os urgentes e os que vencem antes no topo, e filtra', () => {
    const rows = [row('a'), row('b', { firstDueAt: NOW + 5 * MIN }), row('c', { priority: 3, agent: { id: 'ana', name: 'Ana' }, tags: ['vip'] })];
    const ids = (filters = {}) => pickTickets(rows, { ...NO_FILTERS, ...filters }, NOW).map(({ id }) => id).join('');
    expect(ids()).toBe('cba');
    expect(ids({ agent: 'none' })).toBe('ba');
    expect(ids({ text: 'ana', tag: 'vip' })).toBe('c');
    expect(ids({ text: 'cliente b' })).toBe('b');
  });
});

describe('HelpDesk', () => {
  it('move no quadro e volta atrás quando o bot recusa', async () => {
    const runAction = bot({ tickets: board([row('a')]), 'ticket-update': new Error('Você abriu este ticket.') });
    render(<HelpDesk runAction={runAction} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Quadro' }));
    const target = screen.getByRole('region', { name: 'Em atendimento' });
    fireEvent.drop(target, { dataTransfer: { getData: () => 'a' } });
    expect(within(target).getByText('Cliente a')).toBeTruthy();
    expect(await screen.findByText('Você abriu este ticket.')).toBeTruthy();
    expect(runAction).toHaveBeenLastCalledWith('ticket-update', { id: 'a', field: 'state', value: 'ativo' });
    expect(within(screen.getByRole('region', { name: 'Novo' })).getByText('Cliente a')).toBeTruthy();
  });

  it('responde com um texto pronto e não perde o texto quando o envio falha', async () => {
    const answers: Record<string, unknown> = { tickets: board([row('a')]), ticket: details(row('a')), 'ticket-reply': new Error('O canal deste ticket foi apagado no Discord.') };
    const runAction = bot(answers);
    render(<HelpDesk runAction={runAction} />);
    fireEvent.click(await screen.findByText('Cliente a'));
    expect(await screen.findByText('Não recebi')).toBeTruthy();
    await choose('Resposta pronta', 'Olá');
    const text = screen.getByLabelText('Resposta') as HTMLTextAreaElement;
    expect(text.value).toBe('Olá! Como posso ajudar?');
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(await screen.findByText('O canal deste ticket foi apagado no Discord.')).toBeTruthy();
    expect(text.value).toBe('Olá! Como posso ajudar?');
    answers['ticket-reply'] = details(row('a'), { messages: [{ id: 'm2', author: 'Ana', client: false, at: NOW, text: 'Olá! Como posso ajudar?' }] });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(await screen.findByText('Ana')).toBeTruthy();
    expect(text.value).toBe('');
  });

  it('a sugestão da IA só entra na resposta quando o atendente escolhe, e some no limite', async () => {
    const runAction = bot({ tickets: board([row('a')], { ai: { used: 1, limit: 2 } }), ticket: details(row('a')), 'ticket-ai': { text: 'Vou verificar.', used: 2, limit: 2 } });
    render(<HelpDesk runAction={runAction} />);
    fireEvent.click(await screen.findByText('Cliente a'));
    fireEvent.click(await screen.findByRole('button', { name: 'Sugerir resposta' }));
    expect(await screen.findByText('Vou verificar.')).toBeTruthy();
    const text = screen.getByLabelText('Resposta') as HTMLTextAreaElement;
    expect(text.value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Usar na resposta' }));
    expect(text.value).toBe('Vou verificar.');
    expect(runAction.mock.calls.some(([kind]) => kind === 'ticket-reply')).toBe(false);
    expect((screen.getByRole('button', { name: 'Resumir' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('volta para a fila quando o ticket vai para outra equipe', async () => {
    vi.spyOn(window, 'alert').mockImplementation(() => {});
    const answers: Record<string, unknown> = { tickets: board([row('a')]), ticket: details(row('a')), 'ticket-update': { ticket: null } };
    const runAction = bot(answers);
    render(<HelpDesk runAction={runAction} />);
    fireEvent.click(await screen.findByText('Cliente a'));
    await screen.findByText('Não recebi');
    answers.tickets = board([]);
    await choose('Equipe', 'Vendas');
    expect(await screen.findByText('Nenhum ticket aberto nas suas equipes.')).toBeTruthy();
    expect(runAction).toHaveBeenCalledWith('ticket-update', { id: 'a', field: 'category', value: 'vendas' });
  });

  it('mostra encerrados com o transcript e as estatísticas por atendente', async () => {
    const numbers = { handled: 3, firstResponseMs: 5 * MIN, resolutionMs: null, rating: 4.5, ratings: 2, missedDeadline: 1 };
    const runAction = bot({
      tickets: board([]), 'tickets-closed': { rows: [{ ...row('z'), closedAt: NOW, rating: 5, transcriptUrl: 'https://davimf.dev/ticket/z' }], more: true },
      'ticket-stats': { ...numbers, pending: 7, waiting: 0, late: 0, ranking: [{ ...numbers, agent: { id: 'ana', name: 'Ana' } }] },
    });
    render(<HelpDesk runAction={runAction} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Encerrados' }));
    expect((await screen.findByRole('link', { name: 'Transcript' })).getAttribute('href')).toBe('https://davimf.dev/ticket/z');
    fireEvent.click(screen.getByRole('button', { name: 'Mais antigos' }));
    await waitFor(() => expect(runAction).toHaveBeenLastCalledWith('tickets-closed', { client: '', page: '1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Estatísticas' }));
    expect(await screen.findByRole('row', { name: 'Ana 3 5 min — 4,5 de 5 (2) 1' })).toBeTruthy();
  });

  it('deixa tentar de novo quando o bot recusa a central', async () => {
    const answers: Record<string, unknown> = { tickets: new Error('Você não é da equipe de nenhuma categoria.') };
    render(<HelpDesk runAction={bot(answers)} />);
    expect(await screen.findByText('Você não é da equipe de nenhuma categoria.')).toBeTruthy();
    answers.tickets = board([]);
    fireEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('Nenhum ticket aberto nas suas equipes.')).toBeTruthy();
  });
});
