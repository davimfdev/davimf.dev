import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ExternalLink } from 'lucide-react';
import { describeError } from './api';
import { dateTime, duration, type ClosedRow, type Numbers, type RunAction, type Stats } from './ticketDesk';
import { SelectField } from './SelectField';

const PERIODS = [{ value: '7', label: 'Últimos 7 dias' }, { value: '30', label: 'Últimos 30 dias' }, { value: '90', label: 'Últimos 90 dias' }, { value: '0', label: 'Desde o início' }];
const time = (ms: number | null) => (ms === null ? '—' : duration(ms));
const rating = ({ rating: average, ratings }: Numbers) => (average === null ? '—' : `${average.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} de 5 (${ratings})`);

export function ClosedList({ rows, empty }: { rows: ClosedRow[]; empty: string }) {
  if (!rows.length) return <p className="bd-ticket-empty">{empty}</p>;
  return <ul className="bd-ticket-history">{rows.map((row) => <li key={row.id}>
    <strong>{row.client.name}</strong>
    <small>{[row.emoji, row.category].filter(Boolean).join(' ')} · {row.agent?.name ?? 'Sem atendente'}{row.closedAt && ` · fechado em ${dateTime(row.closedAt)}`}{row.rating && ` · nota ${row.rating}`}</small>
    {row.transcriptUrl && <a href={row.transcriptUrl} target="_blank" rel="noreferrer">Transcript <ExternalLink aria-hidden="true" size={13} /></a>}
  </li>)}</ul>;
}

export function ClosedTickets({ runAction }: { runAction: RunAction }) {
  const [client, setClient] = useState('');
  const [query, setQuery] = useState({ client: '', page: 0 });
  const [answer, setAnswer] = useState<{ rows: ClosedRow[]; more: boolean } | null>(null);
  const [status, setStatus] = useState('');

  useEffect(() => {
    let current = true;
    setStatus('Buscando…');
    runAction('tickets-closed', { client: query.client, page: String(query.page) })
      .then((result) => { if (current) { setAnswer(JSON.parse(result)); setStatus(''); } })
      .catch((reason) => { if (current) setStatus(describeError(reason)); });
    return () => { current = false; };
  }, [query, runAction]);
  const search = (event: FormEvent) => { event.preventDefault(); setQuery({ client: client.trim(), page: 0 }); };

  return <section className="bd-editor" aria-label="Tickets encerrados">
    <header><div><h2>Encerrados</h2><small>A busca é só pelo cliente. As conversas ficam cifradas no transcript, que pede a senha entregue no fechamento.</small></div></header>
    <form className="bd-inline" onSubmit={search}>
      <input type="search" className="bd-desk-search" aria-label="Cliente" placeholder="Nome ou ID do cliente" maxLength={100} value={client} onChange={(event) => setClient(event.target.value)} />
      <button type="submit" className="bd-button bd-button--quiet">Buscar</button>
      <span role="status">{status}</span>
    </form>
    {answer && <ClosedList rows={answer.rows} empty="Nenhum ticket encerrado." />}
    {answer && (query.page > 0 || answer.more) && <div className="bd-card-actions">
      <button type="button" className="bd-button bd-button--quiet" disabled={!query.page || Boolean(status)} onClick={() => setQuery({ ...query, page: query.page - 1 })}>Mais recentes</button>
      <button type="button" className="bd-button bd-button--quiet" disabled={!answer.more || Boolean(status)} onClick={() => setQuery({ ...query, page: query.page + 1 })}>Mais antigos</button>
    </div>}
  </section>;
}

export function TicketStats({ runAction }: { runAction: RunAction }) {
  const [days, setDays] = useState('30');
  const [stats, setStats] = useState<Stats | null>(null);
  const [status, setStatus] = useState('');
  const load = useCallback((period: string) => {
    let current = true;
    setStatus('Calculando…');
    runAction('ticket-stats', { days: period })
      .then((result) => { if (current) { setStats(JSON.parse(result) as Stats); setStatus(''); } })
      .catch((reason) => { if (current) setStatus(describeError(reason)); });
    return () => { current = false; };
  }, [runAction]);
  useEffect(() => load(days), [days, load]);

  return <section className="bd-editor" aria-label="Estatísticas">
    <header><div><h2>Estatísticas</h2><small>Dos tickets das suas equipes. Cada um conta para quem o atendia no fechamento.</small></div>
      <SelectField id="desk-period" label="Período" value={days} options={PERIODS} onChange={setDays} /></header>
    {status && <p role="status" className="bd-ticket-empty">{status}</p>}
    {stats && <>
      <dl className="bd-desk-numbers">
        {([['Atendidos', stats.handled], ['Primeira resposta', time(stats.firstResponseMs)], ['Resolução', time(stats.resolutionMs)], ['Avaliação média', rating(stats)],
          ['Fora do prazo', stats.missedDeadline], ['Pendentes agora', stats.pending], ['Sem atendente agora', stats.waiting], ['Atrasados agora', stats.late]] as const)
          .map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      {stats.ranking.length > 0 && <div className="bd-desk-table"><table>
        <caption>Por atendente</caption>
        <thead><tr><th scope="col">Atendente</th><th scope="col">Atendidos</th><th scope="col">Primeira resposta</th><th scope="col">Resolução</th><th scope="col">Avaliação</th><th scope="col">Fora do prazo</th></tr></thead>
        <tbody>{stats.ranking.map((line) => <tr key={line.agent.id}><th scope="row">{line.agent.name}</th><td>{line.handled}</td><td>{time(line.firstResponseMs)}</td><td>{time(line.resolutionMs)}</td><td>{rating(line)}</td><td>{line.missedDeadline}</td></tr>)}</tbody>
      </table></div>}
    </>}
  </section>;
}
