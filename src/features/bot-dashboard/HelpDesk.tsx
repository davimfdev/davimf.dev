import { useCallback, useEffect, useRef, useState } from 'react';
import { Columns3, List, RefreshCw } from 'lucide-react';
import { describeError } from './api';
import { useDashboardContext } from './dashboardContext';
import { deadline, duration, NO_FILTERS, pickTickets, PRIORITIES, toOptions, type Board, type Filters, type RunAction, type TicketRow } from './ticketDesk';
import { ClosedTickets, TicketStats } from './HelpDeskReports';
import { SelectField } from './SelectField';
import { TicketDetail } from './TicketDetail';
import './ticketDesk.css';

const REFRESH_MS = 30_000;
const VIEW_KEY = 'bd-helpdesk-view';
const TABS = [['open', 'Abertos'], ['closed', 'Encerrados'], ['stats', 'Estatísticas']] as const;

export function HelpDeskSection() {
  return <HelpDesk runAction={useDashboardContext().runAction} />;
}

/** A central de tickets. O bot só mostra os tickets das equipes de quem está logado, e confere isso a cada pedido. */
export function HelpDesk({ runAction }: { runAction: RunAction }) {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('open');
  const [board, setBoard] = useState<Board | null>(null);
  const [status, setStatus] = useState('Consultando o bot…');
  const [busy, setBusy] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);
  /** Sobe a cada mudança feita aqui: uma consulta que saiu antes dela traria o ticket como era. */
  const changes = useRef(0);

  const load = useCallback(async (quiet = false) => {
    const before = changes.current;
    if (!quiet) { setBusy(true); setStatus('Consultando o bot…'); }
    try {
      const next = JSON.parse(await runAction('tickets')) as Board;
      if (before === changes.current) setBoard(next);
      setStatus('');
    } catch (reason) { setStatus(describeError(reason)); }
    finally { if (!quiet) setBusy(false); }
  }, [runAction]);
  useEffect(() => { void load(); }, [load]);
  // Com um ticket aberto quem se atualiza é a conversa dele.
  useEffect(() => {
    if (tab !== 'open' || openId) return;
    const timer = setInterval(() => { if (!document.hidden) void load(true); }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [tab, openId, load]);

  const put = useCallback((id: string, ticket: TicketRow | null) => {
    changes.current++;
    setBoard((current) => current && { ...current, tickets: current.tickets.flatMap((row) => (row.id !== id ? [row] : ticket ? [ticket] : [])) });
  }, []);

  const move = async (ticket: TicketRow, state: string) => {
    if (ticket.state === state) return;
    put(ticket.id, { ...ticket, state }); setStatus('');
    try { put(ticket.id, (JSON.parse(await runAction('ticket-update', { id: ticket.id, field: 'state', value: state })) as { ticket: TicketRow | null }).ticket); }
    catch (reason) { put(ticket.id, ticket); setStatus(describeError(reason)); }
  };

  const setAvailable = async (on: boolean) => {
    changes.current++; setBusy(true);
    try { setStatus(await runAction('ticket-available', { on: on ? '1' : '0' })); setBoard((current) => current && { ...current, available: on }); }
    catch (reason) { setStatus(describeError(reason)); }
    finally { setBusy(false); }
  };

  if (!board) return <><p role="status">{status}</p>{!busy && <button type="button" className="bd-button bd-button--quiet" onClick={() => void load()}>Tentar de novo</button>}</>;
  const opened = board.tickets.find(({ id }) => id === openId);

  return <div className="bd-desk">
    <div className="bd-desk-bar">
      <nav className="bd-desk-tabs" aria-label="Central de tickets">{TABS.map(([id, label]) =>
        <button key={id} type="button" aria-pressed={tab === id} onClick={() => { setTab(id); setOpenId(null); }}>{label}</button>)}</nav>
      <label className="bd-desk-available"><input type="checkbox" checked={board.available} disabled={busy} onChange={(event) => void setAvailable(event.target.checked)} /> Disponível para receber tickets</label>
    </div>
    {tab === 'closed' ? <ClosedTickets runAction={runAction} /> : tab === 'stats' ? <TicketStats runAction={runAction} />
      : openId ? <TicketDetail key={openId} id={openId} row={opened} board={board} runAction={runAction} onChange={put} onBack={() => { setOpenId(null); void load(true); }} />
      : <Queue board={board} busy={busy} status={status} onRefresh={() => void load()} onOpen={setOpenId} onMove={(ticket, state) => void move(ticket, state)} />}
  </div>;
}

function Queue({ board, busy, status, onRefresh, onOpen, onMove }: {
  board: Board; busy: boolean; status: string; onRefresh: () => void; onOpen: (id: string) => void; onMove: (ticket: TicketRow, state: string) => void;
}) {
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [kanban, setKanban] = useState(() => localStorage.getItem(VIEW_KEY) === 'kanban');
  const [over, setOver] = useState('');
  const now = Date.now();
  const rows = pickTickets(board.tickets, filters, now);
  const mine = board.categories.filter((category) => category.mine);
  const agents = new Map(mine.flatMap((category) => category.agents).map(({ id, name }) => [id, name]));
  const set = (key: keyof Filters) => (value: string) => setFilters((current) => ({ ...current, [key]: value }));
  const view = (next: boolean) => { setKanban(next); localStorage.setItem(VIEW_KEY, next ? 'kanban' : 'list'); };
  const filter = (key: keyof Filters, label: string, any: string, options: Array<{ value: string; label: string }>) =>
    <SelectField id={`desk-${key}`} label={label} value={filters[key]} options={[{ value: '', label: any }, ...options]} onChange={set(key)} />;

  return <>
    <div className="bd-desk-filters">
      <div className="bd-field"><input type="search" aria-label="Buscar ticket" placeholder="Cliente, atendente ou ID" value={filters.text} onChange={(event) => set('text')(event.target.value)} /></div>
      {filter('category', 'Categoria', 'Todas as categorias', mine.map(({ id, name }) => ({ value: id, label: name })))}
      {filter('agent', 'Atendente', 'Qualquer atendente', [{ value: board.me, label: 'Meus' }, { value: 'none', label: 'Sem atendente' }, ...[...agents].filter(([id]) => id !== board.me).map(([value, label]) => ({ value, label }))])}
      {filter('priority', 'Prioridade', 'Qualquer prioridade', PRIORITIES)}
      {board.tags.length > 0 && filter('tag', 'Etiqueta', 'Qualquer etiqueta', toOptions(board.tags))}
    </div>
    <div className="bd-desk-bar">
      <span role="status">{status || `${rows.length} de ${board.tickets.length} tickets abertos`}</span>
      <div className="bd-desk-tabs" role="group" aria-label="Modo de exibição">
        <button type="button" aria-pressed={!kanban} onClick={() => view(false)}><List aria-hidden="true" /> Lista</button>
        <button type="button" aria-pressed={kanban} onClick={() => view(true)}><Columns3 aria-hidden="true" /> Quadro</button>
        <button type="button" aria-label="Atualizar" disabled={busy} onClick={onRefresh}><RefreshCw aria-hidden="true" /></button>
      </div>
    </div>
    {kanban ? <div className="bd-kanban">{board.states.map((state) => {
      const cards = rows.filter((ticket) => ticket.state === state.id);
      return <section key={state.id} aria-label={state.name} className={over === state.id ? 'is-over' : undefined}
        onDragOver={(event) => { event.preventDefault(); setOver(state.id); }} onDragLeave={() => setOver('')}
        onDrop={(event) => {
          event.preventDefault(); setOver('');
          const ticket = board.tickets.find(({ id }) => id === event.dataTransfer.getData('text/plain'));
          if (ticket) onMove(ticket, state.id);
        }}>
        <h2>{state.name} <span>{cards.length}</span></h2>
        {cards.map((ticket) => <TicketCard key={ticket.id} ticket={ticket} board={board} now={now} draggable onOpen={onOpen} />)}
      </section>;
    })}</div>
      : rows.length ? <div className="bd-desk-list">{rows.map((ticket) => <TicketCard key={ticket.id} ticket={ticket} board={board} now={now} onOpen={onOpen} />)}</div>
        : <p className="bd-guidance">{board.tickets.length ? 'Nenhum ticket com esses filtros.' : 'Nenhum ticket aberto nas suas equipes.'}</p>}
  </>;
}

function TicketCard({ ticket, board, now, draggable = false, onOpen }: { ticket: TicketRow; board: Board; now: number; draggable?: boolean; onOpen: (id: string) => void }) {
  const due = deadline(ticket, now);
  return <button type="button" className="bd-ticket" draggable={draggable} onClick={() => onOpen(ticket.id)} onDragStart={(event) => event.dataTransfer.setData('text/plain', ticket.id)}>
    <span className="bd-ticket-title"><strong>{ticket.client.name}</strong><small>{[ticket.emoji, ticket.category].filter(Boolean).join(' ')}</small></span>
    <span className="bd-ticket-tags">
      {ticket.priority !== 1 && <span className={`bd-tag bd-tag--p${ticket.priority}`}>{PRIORITIES[ticket.priority]?.label}</span>}
      {!draggable && <span className="bd-tag">{board.states.find(({ id }) => id === ticket.state)?.name}</span>}
      {ticket.status === 'CLOSING' && <span className="bd-tag">Fechando…</span>}
      {board.tags.filter(({ id }) => ticket.tags.includes(id)).map(({ id, name }) => <span key={id} className="bd-tag">{name}</span>)}
    </span>
    <small>{ticket.agent?.name ?? 'Sem atendente'} · aberto há {duration(now - ticket.createdAt)}{due && <> · <span className={due.late ? 'is-late' : undefined}>{due.text}</span></>}</small>
  </button>;
}
