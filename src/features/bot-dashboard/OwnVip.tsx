import { useCallback, useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { describeError } from './api';
import { ColorField } from './ColorField';
import { useDashboardContext, type DashboardContext } from './dashboardContext';

type Guest = { id: string; name: string };
type Person = Guest & { username: string; avatar: string };
type People = { rows: Person[]; total: number; pageSize: number };
/** `role.icon` nulo: o servidor ainda não tem boost para emoji em cargo. `note`: o Discord segurou a mudança. */
type Answer = {
  plan: string; expiresAt: number | null; reveal: boolean; call: { name: string } | null;
  role: { name: string; color: string; icon: string | null } | null; access: Guest[]; note?: string;
  bulk?: { text: string; running: boolean } | null;
};
type Card = 'page' | 'call' | 'role' | 'guests';
type Run = (card: Card, kind: string, payload: Record<string, string>, done?: string) => Promise<void>;
type CardProps = { busy: boolean; status: ReactNode; run: Run };

const DATA_PALETTE_NO_COLOR = '#99AAB5'; // o cinza que o Discord mostra em cargo sem cor

export function OwnVipSection() {
  return <OwnVip runAction={useDashboardContext().runAction} />;
}

/** O /vip painel no site. O bot só mexe no VIP de quem pediu e só mostra o que o plano dá. */
export function OwnVip({ runAction }: Pick<DashboardContext, 'runAction'>) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [status, setStatus] = useState<{ card: Card; text: string }>({ card: 'page', text: '' });
  const [busy, setBusy] = useState(true);

  const run = useCallback<Run>(async (card, kind, payload, done = '') => {
    setBusy(true); setStatus({ card, text: 'Consultando o bot…' });
    try {
      const next = JSON.parse(await runAction(kind, payload)) as Answer;
      setAnswer(next); setStatus({ card, text: next.note ?? done });
    } catch (reason) { setStatus({ card, text: describeError(reason) }); }
    finally { setBusy(false); }
  }, [runAction]);
  useEffect(() => { void run('page', 'vip', {}); }, [run]);
  // Enquanto o bot marca ou desmarca todo mundo, a tela acompanha sozinha.
  useEffect(() => {
    if (!answer?.bulk?.running || busy) return;
    let current = true;
    const refresh = () => runAction('vip').then((result) => { if (current) setAnswer(JSON.parse(result) as Answer); })
      .catch(() => { if (current) timer = setTimeout(refresh, 10_000); });
    let timer = setTimeout(refresh, 10_000);
    return () => { current = false; clearTimeout(timer); };
  }, [answer, busy, runAction]);

  const cardProps = (card: Card): CardProps => ({ busy, run, status: <span role="status">{status.card === card && status.text}</span> });
  if (!answer) return <><p role="status">{status.text}</p>{!busy && <button type="button" className="bd-button bd-button--quiet" onClick={() => void run('page', 'vip', {})}>Tentar de novo</button>}</>;

  return <>
    <p className="bd-guidance"><span><strong>{answer.plan}</strong> · {answer.expiresAt
      ? `vale até ${new Date(answer.expiresAt).toLocaleString('pt-BR', { dateStyle: 'long', timeStyle: 'short' })}` : 'sem prazo para acabar'}</span></p>
    {!answer.call && !answer.role && <p>Seu plano não dá call nem cargo próprios.</p>}
    {answer.call && <CallCard key={`call ${answer.call.name}`} name={answer.call.name} reveal={answer.reveal} {...cardProps('call')} />}
    {answer.role && <RoleCard key={`role ${JSON.stringify(answer.role)}`} role={answer.role} {...cardProps('role')} />}
    {(answer.call || answer.role) && <GuestsCard guests={answer.access} bulk={answer.bulk?.text} hasCall={Boolean(answer.call)} hasRole={Boolean(answer.role)} runAction={runAction} {...cardProps('guests')} />}
  </>;
}

function CallCard({ name, reveal, busy, status, run }: CardProps & { name: string; reveal: boolean }) {
  const id = useId();
  const [draft, setDraft] = useState(name);
  const submit = (event: FormEvent) => { event.preventDefault(); void run('call', 'vip-call', { name: draft.trim() }, 'Nome da call alterado.'); };
  return <section className="bd-editor" aria-label="Sua call" aria-busy={busy}>
    <header><div><h2>Sua call</h2></div></header>
    <form onSubmit={submit}>
      <div className="bd-editor-grid">
        <div className="bd-field"><label htmlFor={`${id}-name`}>Nome</label>
          <input id={`${id}-name`} required maxLength={100} autoComplete="off" value={draft} disabled={busy} onChange={(event) => setDraft(event.target.value)} />
          <small>O Discord deixa trocar 2 vezes a cada 10 minutos.</small></div>
        <label className="bd-toggle" htmlFor={`${id}-reveal`}>
          <span><strong>Mostrar quando tiver gente</strong><small>Todos veem a call enquanto você ou um convidado está nela. Só convidados entram.</small></span>
          <input id={`${id}-reveal`} type="checkbox" checked={reveal} disabled={busy}
            onChange={(event) => void run('call', 'vip-reveal', { on: event.target.checked ? '1' : '0' }, 'Salvo. Vale a partir da próxima entrada ou saída da call.')} />
        </label>
      </div>
      <footer>{status}<button type="submit" disabled={busy || !draft.trim() || draft.trim() === name}>Salvar nome</button></footer>
    </form>
  </section>;
}

function RoleCard({ role, busy, status, run }: CardProps & { role: NonNullable<Answer['role']> }) {
  const id = useId();
  const [draft, setDraft] = useState({ name: role.name, color: role.color, emoji: role.icon ?? '' });
  const submit = (event: FormEvent) => { event.preventDefault(); void run('role', 'vip-role', draft, 'Cargo alterado.'); };
  return <section className="bd-editor" aria-label="Seu cargo" aria-busy={busy}>
    <header><div><h2>Seu cargo</h2><small>Você e seus convidados usam este cargo.</small></div></header>
    <form onSubmit={submit}>
      <div className="bd-editor-grid">
        <div className="bd-field"><label htmlFor={`${id}-name`}>Nome</label>
          <input id={`${id}-name`} required maxLength={100} autoComplete="off" value={draft.name} disabled={busy} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></div>
        <div className="bd-field"><label htmlFor={`${id}-emoji`}>Emoji</label>
          <input id={`${id}-emoji`} maxLength={60} autoComplete="off" placeholder="💎 ou :coroa:" value={draft.emoji} disabled={busy || role.icon === null} onChange={(event) => setDraft({ ...draft, emoji: event.target.value })} />
          <small>{role.icon === null ? 'Libera quando o servidor chegar ao nível 2 de boost.' : 'Um emoji comum ou o nome de um emoji do servidor. Vazio tira o emoji.'}</small></div>
        <div className="bd-field bd-field--wide"><label htmlFor={`${id}-color`}>Cor</label>
          <div className="bd-color">
            <ColorField id={`${id}-color`} label="Cor" value={draft.color || DATA_PALETTE_NO_COLOR} disabled={busy} onChange={(color) => setDraft({ ...draft, color })} />
            {draft.color ? <button type="button" className="bd-link" disabled={busy} onClick={() => setDraft({ ...draft, color: '' })}>Tirar a cor</button> : <small>Sem cor</small>}
          </div>
          <small>Só aparece no seu nome se nenhum cargo seu acima deste tiver cor.</small></div>
      </div>
      <footer>{status}<button type="submit" disabled={busy || !draft.name.trim()}>Salvar cargo</button></footer>
    </form>
  </section>;
}

/** Todo mundo do servidor com um check: marcar dá o cargo do VIP, ou libera direto na call se o plano não tem cargo. */
function GuestsCard({ guests, bulk, hasCall, hasRole, runAction, busy, status, run }: CardProps & Pick<DashboardContext, 'runAction'> & { guests: Guest[]; bulk?: string; hasCall: boolean; hasRole: boolean }) {
  const [typed, setTyped] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [people, setPeople] = useState<People | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const [pending, setPending] = useState<{ id: string; on: boolean } | null>(null);
  useEffect(() => { const timer = setTimeout(() => { setQuery(typed.trim()); setPage(0); }, 500); return () => clearTimeout(timer); }, [typed]);
  useEffect(() => {
    let current = true;
    setLoading(true); setError('');
    runAction('vip-search', { query, page: String(page) }).then((result) => { if (current) setPeople(JSON.parse(result) as People); })
      .catch((reason) => { if (current) setError(describeError(reason)); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [runAction, query, page, version]);

  const change = async (person: Person, on: boolean) => {
    setPending({ id: person.id, on });
    await run('guests', 'vip-access', { userId: person.id, on: on ? '1' : '0' }, on ? `${person.name} agora tem acesso.` : `${person.name} não tem mais acesso.`);
    setPending(null);
  };
  const changeAll = (on: boolean) => {
    const question = on
      ? `Dar acesso a todas as pessoas do servidor?${hasRole ? ' Todas recebem o seu cargo.' : ''} Em servidor grande isso leva vários minutos.`
      : `Tirar o acesso de todos os convidados?${hasRole ? ' Eles perdem o seu cargo.' : ''}`;
    if (window.confirm(question)) void run('guests', 'vip-access-all', { on: on ? '1' : '0' });
  };
  const pages = people ? Math.max(1, Math.ceil(people.total / people.pageSize)) : 1;
  const text = !hasCall ? 'Marque quem usa o seu cargo.' : hasRole ? 'Marque quem pode entrar na sua call. Quem você marcar recebe o seu cargo.' : 'Marque quem pode entrar na sua call.';

  return <section className="bd-editor" aria-label="Convidados" aria-busy={busy || loading}>
    <header><div><h2>Convidados</h2><small>{text}</small></div><span>{guests.length}</span></header>
    <div className="bd-editor-body">
      <div className="bd-field"><input type="search" aria-label="Buscar pessoa" placeholder="Buscar por nome ou ID" maxLength={100} value={typed} onChange={(event) => setTyped(event.target.value)} /></div>
      {!query && <div className="bd-bot-row">
        <button type="button" className="bd-button bd-button--quiet" disabled={busy} onClick={() => changeAll(true)}>Marcar todos</button>
        <button type="button" className="bd-button bd-button--quiet" disabled={busy || (!guests.length && !bulk)} onClick={() => changeAll(false)}>Desmarcar todos</button>
      </div>}
      {bulk && <p role="status">{bulk}</p>}
      {error ? <p role="status">{error} <button type="button" className="bd-link" onClick={() => setVersion((value) => value + 1)}>Tentar de novo</button></p>
        : loading ? <p role="status">Carregando as pessoas…</p> : <p>{status}</p>}
      {people && !people.rows.length && !loading && !error && <p>{query ? 'Ninguém com esse nome no servidor.' : 'Ninguém para mostrar.'}</p>}
      {people && people.rows.length > 0 && <ul className="bd-own-vip-people">{people.rows.map((person) => <li key={person.id}><label>
        <img className="bd-member-avatar" src={person.avatar} alt="" loading="lazy" />
        <span><strong>{person.name}</strong><small>{person.username}</small></span>
        <input type="checkbox" aria-label={person.name} disabled={busy} checked={pending?.id === person.id ? pending.on : guests.some(({ id }) => id === person.id)}
          onChange={(event) => void change(person, event.target.checked)} />
      </label></li>)}</ul>}
      {pages > 1 && <div className="bd-bot-row">
        <button type="button" className="bd-button bd-button--quiet" disabled={loading || page === 0} onClick={() => setPage(page - 1)}>Anterior</button>
        <span>Página {page + 1} de {pages}</span>
        <button type="button" className="bd-button bd-button--quiet" disabled={loading || page + 1 >= pages} onClick={() => setPage(page + 1)}>Próxima</button>
      </div>}
    </div>
  </section>;
}
