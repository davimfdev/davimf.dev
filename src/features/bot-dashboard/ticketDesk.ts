import type { DashboardContext } from './dashboardContext';

export type RunAction = DashboardContext['runAction'];
export type Person = { id: string; name: string };
export type Option = { id: string; name: string; body?: string | null };
type Summary = {
  id: string; categoryId: string | null; category: string; emoji: string | null; status: string; client: Person; agent: Person | null;
  priority: number; createdAt: number; firstResponseAt: number | null;
};
export type TicketRow = Summary & { state: string; tags: string[]; channelId: string; firstDueAt: number | null; resolveDueAt: number | null; lastAt: number };
export type ClosedRow = Summary & { closedAt: number | null; rating: number | null; transcriptUrl: string | null };
export type Board = {
  me: string; available: boolean; tickets: TicketRow[]; states: Option[]; tags: Option[]; replies: Option[]; ai: { used: number; limit: number } | null;
  categories: Array<{ id: string; name: string; emoji: string | null; mine: boolean; agents: Person[] }>;
};
export type TimelineItem = { id: string; event?: boolean; author?: string; client?: boolean; at: number; text: string; files?: Array<{ name: string; url: string }> };
export type Purchase = { kind: string; id: string; status: string; cents: number; at: number };
export type TicketDetails = { ticket: TicketRow; reason: string | null; messages: TimelineItem[]; history: ClosedRow[]; purchases?: Purchase[] };
export type Numbers = { handled: number; firstResponseMs: number | null; resolutionMs: number | null; rating: number | null; ratings: number; missedDeadline: number };
export type Stats = Numbers & { pending: number; waiting: number; late: number; ranking: Array<Numbers & { agent: Person }> };

export const PRIORITIES = ['Baixa', 'Normal', 'Alta', 'Urgente'].map((label, value) => ({ value: String(value), label }));
export const toOptions = (items: Option[]) => items.map(({ id, name }) => ({ value: id, label: name }));

/** "2 d 3 h", "1 h 5 min": as duas maiores unidades, como a pessoa falaria. */
export function duration(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return 'menos de 1 min';
  const parts = [[Math.floor(minutes / 1440), 'd'], [Math.floor(minutes / 60) % 24, 'h'], [minutes % 60, 'min']] as const;
  const first = parts.findIndex(([amount]) => amount > 0);
  return parts.slice(first, first + 2).filter(([amount]) => amount > 0).map(([amount, unit]) => `${amount} ${unit}`).join(' ');
}

export const dateTime = (at: number) => new Date(at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

/** O prazo que corre agora: primeiro o da resposta, depois o da resolução. */
export function deadline(ticket: TicketRow, now: number): { at: number; late: boolean; text: string } | null {
  const answering = !ticket.firstResponseAt && ticket.firstDueAt !== null;
  const at = answering ? ticket.firstDueAt : ticket.resolveDueAt;
  if (at === null) return null;
  const late = at < now;
  return { at, late, text: `${answering ? 'Responder' : 'Resolver'}: ${late ? `atrasado há ${duration(now - at)}` : `faltam ${duration(at - now)}`}` };
}

export type Filters = { text: string; category: string; agent: string; priority: string; tag: string };
export const NO_FILTERS: Filters = { text: '', category: '', agent: '', priority: '', tag: '' };

/** Os tickets que passam nos filtros, dos mais urgentes para os menos: prioridade, prazo e idade. */
export function pickTickets(tickets: TicketRow[], filters: Filters, now: number): TicketRow[] {
  const text = filters.text.trim().toLowerCase();
  const due = (ticket: TicketRow) => deadline(ticket, now)?.at ?? Infinity;
  return tickets.filter((ticket) =>
    (!text || [ticket.id, ticket.client.id, ticket.client.name, ticket.agent?.name ?? ''].some((value) => value.toLowerCase().includes(text)))
    && (!filters.category || ticket.categoryId === filters.category)
    && (!filters.agent || (filters.agent === 'none' ? !ticket.agent : ticket.agent?.id === filters.agent))
    && (!filters.priority || String(ticket.priority) === filters.priority)
    && (!filters.tag || ticket.tags.includes(filters.tag)))
    .sort((a, b) => b.priority - a.priority || (due(a) === due(b) ? 0 : due(a) - due(b)) || a.createdAt - b.createdAt);
}
