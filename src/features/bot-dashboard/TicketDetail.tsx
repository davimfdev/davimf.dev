import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, Send, Sparkles } from 'lucide-react';
import { describeError } from './api';
import { dateTime, deadline, PRIORITIES, toOptions, type Board, type Purchase, type RunAction, type TicketDetails, type TicketRow } from './ticketDesk';
import { ClosedList } from './HelpDeskReports';
import { SelectField } from './SelectField';

const REFRESH_MS = 20_000;
const REPLY_MAX = 1800;
const PURCHASE: Record<string, string> = { budget: 'Orçamento', order: 'Pedido', purchase: 'Compra' };
const PURCHASE_STATUS: Record<string, string> = {
  PENDING: 'pendente', APPROVED: 'aprovado', REJECTED: 'recusado', EXPIRED: 'vencido', CANCELLED: 'cancelado',
  paid: 'pago', pending: 'pendente', cancelled: 'cancelado', refunded: 'estornado',
};

/** Um ticket aberto: a conversa do canal, a resposta e o que dá para mudar nele. */
export function TicketDetail({ id, row, board, runAction, onChange, onBack }: {
  id: string; row?: TicketRow; board: Board; runAction: RunAction; onChange: (id: string, ticket: TicketRow | null) => void; onBack: () => void;
}) {
  const [details, setDetails] = useState<TicketDetails | null>(null);
  const [status, setStatus] = useState('Lendo a conversa…');
  const [busy, setBusy] = useState(true);
  const [text, setText] = useState('');
  const [ai, setAi] = useState<{ mode: string; text: string } | null>(null);
  const [usage, setUsage] = useState(board.ai);
  const changes = useRef(0);
  const list = useRef<HTMLOListElement>(null);
  const fieldId = useId();

  /** Um pedido da pessoa por vez; o resultado é o texto do bot, ou null se ele recusou. */
  const ask = async (kind: string, payload: Record<string, string>, doing: string, done = '') => {
    changes.current++; setBusy(true); setStatus(doing);
    try { const answer = await runAction(kind, { id, ...payload }); setStatus(done); return answer; }
    catch (reason) { setStatus(describeError(reason)); return null; }
    finally { setBusy(false); }
  };
  const show = useCallback((answer: string) => {
    const next = JSON.parse(answer) as TicketDetails;
    setDetails(next); onChange(id, next.ticket);
  }, [id, onChange]);
  const load = useCallback(async (quiet = false) => {
    const before = changes.current;
    try { const answer = await runAction('ticket', { id }); if (before === changes.current) { show(answer); setStatus(''); } }
    catch (reason) { if (before === changes.current) setStatus(describeError(reason)); }
    finally { if (!quiet) setBusy(false); }
  }, [id, runAction, show]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) void load(true); }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);
  const last = details?.messages.at(-1)?.id;
  useEffect(() => { if (list.current) list.current.scrollTop = list.current.scrollHeight; }, [last]);

  const back = <button type="button" className="bd-button bd-button--quiet" onClick={onBack}><ArrowLeft aria-hidden="true" /> Tickets abertos</button>;
  const ticket = row ?? details?.ticket;
  if (!details || !ticket) return <><div className="bd-desk-bar">{back}<span role="status">{status}</span></div></>;

  const update = async (field: string, value: string) => {
    const answer = await ask('ticket-update', { field, value }, 'Salvando…', 'Salvo.');
    if (!answer) return;
    const next = (JSON.parse(answer) as { ticket: TicketRow | null }).ticket;
    onChange(id, next);
    if (!next) { window.alert('Ticket encaminhado para uma equipe que não é a sua.'); onBack(); }
  };
  const reply = async (event: FormEvent) => {
    event.preventDefault();
    const answer = await ask('ticket-reply', { text: text.trim() }, 'Enviando…', 'Resposta enviada.');
    if (answer) { setText(''); setAi(null); show(answer); }
  };
  const askAi = async (mode: string) => {
    const answer = await ask('ticket-ai', { mode }, 'A IA está lendo a conversa…');
    if (!answer) return;
    const next = JSON.parse(answer) as { text: string; used: number; limit: number };
    setAi({ mode, text: next.text }); setUsage({ used: next.used, limit: next.limit });
  };
  const close = async () => {
    const reason = window.prompt('Fechar este ticket? O cliente recebe o transcript. Motivo (opcional):');
    if (reason === null) return;
    if (await ask('ticket-close', { reason: reason.trim().slice(0, 400) }, 'Fechando…')) { onChange(id, null); onBack(); }
  };
  const add = (extra: string) => setText((current) => (current.trim() ? `${current.trimEnd()}\n${extra}` : extra).slice(0, REPLY_MAX));

  const team = board.categories.find((category) => category.id === ticket.categoryId)?.agents ?? [];
  const due = deadline(ticket, Date.now());
  const pick = (field: string, label: string, value: string, options: Array<{ value: string; label: string }>, placeholder?: string) =>
    <div className="bd-field"><span>{label}</span><SelectField id={`${fieldId}-${field}`} label={label} value={value} options={options} placeholder={placeholder} disabled={busy}
      onChange={(next) => { if (next !== value) void update(field, next); }} /></div>;
  const outOfAi = usage !== null && usage.used >= usage.limit;

  return <>
    <div className="bd-desk-bar">{back}<span role="status">{status}</span></div>
    <div className="bd-ticket-detail">
      <section className="bd-editor" aria-label="Conversa" aria-busy={busy}>
        <header><div><h2>{ticket.client.name}</h2><small>{[ticket.emoji, ticket.category].filter(Boolean).join(' ')} · aberto em {dateTime(ticket.createdAt)}{due && <> · <span className={due.late ? 'is-late' : undefined}>{due.text}</span></>}</small></div></header>
        <ol ref={list} className="bd-conversation" tabIndex={0} aria-label="Mensagens">
          {details.reason && <li className="is-client"><strong>Ao abrir</strong><p>{details.reason}</p></li>}
          {details.messages.map((message) => message.event
            ? <li key={message.id} className="is-event"><small>{message.text} · {dateTime(message.at)}</small></li>
            : <li key={message.id} className={message.client ? 'is-client' : undefined}>
              <strong>{message.author}</strong> <small>{message.client ? 'cliente' : 'equipe'} · {dateTime(message.at)}</small>
              {message.text && <p>{message.text}</p>}
              {message.files?.map((file) => <a key={file.url} href={file.url} target="_blank" rel="noreferrer">{file.name}</a>)}
            </li>)}
        </ol>
        <form onSubmit={(event) => void reply(event)}>
          {ai && <div className="bd-guidance"><Sparkles aria-hidden="true" /><div><strong>{ai.mode === 'reply' ? 'Sugestão da IA' : 'Resumo da IA'}</strong><p className="bd-ticket-text">{ai.text}</p>
            {ai.mode === 'reply' && <button type="button" className="bd-link" onClick={() => { add(ai.text); setAi(null); }}>Usar na resposta</button>}</div></div>}
          <div className="bd-field"><label htmlFor={`${fieldId}-text`}>Resposta</label>
            <textarea id={`${fieldId}-text`} required maxLength={REPLY_MAX} value={text} disabled={busy} placeholder="O bot envia no canal do ticket, com o seu nome." onChange={(event) => setText(event.target.value)} /></div>
          <div className="bd-inline">
            {board.replies.length > 0 && <SelectField id={`${fieldId}-ready`} label="Resposta pronta" value="" placeholder="Usar resposta pronta" options={toOptions(board.replies)} disabled={busy}
              onChange={(value) => add(board.replies.find((item) => item.id === value)?.body ?? '')} />}
            {usage && <>
              <button type="button" className="bd-button bd-button--quiet" disabled={busy || outOfAi} onClick={() => void askAi('summary')}><Sparkles aria-hidden="true" /> Resumir</button>
              <button type="button" className="bd-button bd-button--quiet" disabled={busy || outOfAi} onClick={() => void askAi('reply')}><Sparkles aria-hidden="true" /> Sugerir resposta</button>
              <small>IA neste mês: {usage.used} de {usage.limit}</small>
            </>}
          </div>
          <footer><button type="submit" disabled={busy || !text.trim()}><Send aria-hidden="true" size={15} /> Enviar</button></footer>
        </form>
      </section>
      <aside>
        <section className="bd-editor" aria-label="Dados do ticket"><div className="bd-ticket-fields">
          {pick('state', 'Estado', ticket.state, toOptions(board.states))}
          {pick('priority', 'Prioridade', String(ticket.priority), PRIORITIES)}
          {pick('agent', 'Atendente', ticket.agent?.id ?? '', [
            ...(team.some((agent) => agent.id === board.me) ? [] : [{ value: board.me, label: 'Eu' }]),
            ...team.map((agent) => ({ value: agent.id, label: agent.id === board.me ? `${agent.name} (eu)` : agent.name })),
            ...(ticket.agent && ticket.agent.id !== board.me && !team.some((agent) => agent.id === ticket.agent?.id) ? [{ value: ticket.agent.id, label: ticket.agent.name }] : []),
          ], 'Sem atendente')}
          {pick('category', 'Equipe', ticket.categoryId ?? '', board.categories.map((category) => ({ value: category.id, label: [category.emoji, category.name].filter(Boolean).join(' ') })), 'Encaminhar para…')}
          {board.tags.length > 0 && <fieldset disabled={busy}><legend>Etiquetas</legend>{board.tags.map((tag) => <label key={tag.id}><input type="checkbox" checked={ticket.tags.includes(tag.id)}
            onChange={(event) => void update('tags', (event.target.checked ? [...ticket.tags, tag.id] : ticket.tags.filter((item) => item !== tag.id)).join(','))} /> {tag.name}</label>)}</fieldset>}
          <button type="button" className="bd-button bd-button--quiet" disabled={busy || ticket.status === 'CLOSING'} onClick={() => void close()}>Fechar ticket</button>
        </div></section>
        {details.purchases && <section className="bd-editor" aria-label="Compras do cliente"><header><div><h2>Compras</h2></div></header><Purchases items={details.purchases} /></section>}
        <section className="bd-editor" aria-label="Atendimentos anteriores"><header><div><h2>Atendimentos anteriores</h2><small>Das suas equipes. A conversa fica no transcript, que pede a senha.</small></div></header>
          <ClosedList rows={details.history} empty="Nenhum atendimento encerrado." /></section>
      </aside>
    </div>
  </>;
}

function Purchases({ items }: { items: Purchase[] }) {
  if (!items.length) return <p className="bd-ticket-empty">Nenhuma compra.</p>;
  return <ul className="bd-ticket-history">{items.map((item) => <li key={`${item.kind}${item.id}`}>
    <strong>{(item.cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</strong>
    <small>{PURCHASE[item.kind] ?? item.kind} {PURCHASE_STATUS[item.status] ?? item.status} · {dateTime(item.at)}</small>
  </li>)}</ul>;
}
