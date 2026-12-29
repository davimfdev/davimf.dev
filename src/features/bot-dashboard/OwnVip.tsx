import { useCallback, useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { Search, UserMinus, UserPlus } from 'lucide-react';
import { describeError } from './api';
import { ColorField } from './ColorField';
import { useDashboardContext, type DashboardContext } from './dashboardContext';

type Guest = { id: string; name: string };
type Found = Guest & { username: string };
/** `role.icon` nulo: o servidor ainda não tem boost para emoji em cargo. `note`: o Discord segurou a mudança. */
type Answer = {
  plan: string; expiresAt: number | null; reveal: boolean; call: { name: string } | null;
  role: { name: string; color: string; icon: string | null } | null; access: Guest[]; note?: string;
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

  const cardProps = (card: Card): CardProps => ({ busy, run, status: <span role="status">{status.card === card && status.text}</span> });
  if (!answer) return <><p role="status">{status.text}</p>{!busy && <button type="button" className="bd-button bd-button--quiet" onClick={() => void run('page', 'vip', {})}>Tentar de novo</button>}</>;

  return <>
    <p className="bd-guidance"><span><strong>{answer.plan}</strong> · {answer.expiresAt
      ? `vale até ${new Date(answer.expiresAt).toLocaleString('pt-BR', { dateStyle: 'long', timeStyle: 'short' })}` : 'sem prazo para acabar'}</span></p>
    {!answer.call && !answer.role && <p>Seu plano não dá call nem cargo próprios.</p>}
    {answer.call && <CallCard key={`call ${answer.call.name}`} name={answer.call.name} reveal={answer.reveal} {...cardProps('call')} />}
    {answer.role && <RoleCard key={`role ${JSON.stringify(answer.role)}`} role={answer.role} {...cardProps('role')} />}
    {(answer.call || answer.role) && <GuestsCard guests={answer.access} runAction={runAction} {...cardProps('guests')} />}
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

function GuestsCard({ guests, runAction, busy, status, run }: CardProps & Pick<DashboardContext, 'runAction'> & { guests: Guest[] }) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Found[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const search = async (event: FormEvent) => {
    event.preventDefault();
    setSearching(true); setError(''); setFound(null);
    try { setFound(JSON.parse(await runAction('vip-search', { query: query.trim() })) as Found[]); }
    catch (reason) { setError(describeError(reason)); }
    finally { setSearching(false); }
  };
  const access = (guest: Guest, on: boolean) => void run('guests', 'vip-access', { userId: guest.id, on: on ? '1' : '0' }, on ? `${guest.name} já pode entrar.` : `${guest.name} não entra mais.`);
  const candidates = found?.filter(({ id }) => !guests.some((guest) => guest.id === id));

  return <section className="bd-editor bd-collection" aria-label="Convidados" aria-busy={busy || searching}>
    <header><div><h2>Convidados</h2><small>Quem você deixa entrar na sua call.</small></div><span>{guests.length}</span></header>
    <div className="bd-collection-list">
      {guests.length === 0 && <p className="bd-collection-empty">Ninguém convidado ainda.</p>}
      {guests.map((guest) => <article key={guest.id} className="bd-collection-item" aria-label={guest.name}><div className="bd-item-row">
        <div className="bd-item-heading"><strong>{guest.name}</strong></div>
        <div className="bd-item-actions"><button type="button" className="is-danger" aria-label={`Remover ${guest.name}`} disabled={busy} onClick={() => access(guest, false)}><UserMinus /> Remover</button></div>
      </div></article>)}
    </div>
    <form onSubmit={(event) => void search(event)}>
      <div className="bd-field"><div className="bd-inline">
        <input type="search" aria-label="Buscar pessoa para convidar" placeholder="Nome ou ID da pessoa" required maxLength={100} value={query} disabled={searching} onChange={(event) => setQuery(event.target.value)} />
        <button type="submit" className="bd-button bd-button--quiet" disabled={searching || !query.trim()}><Search /> Buscar</button>
      </div></div>
      {candidates?.length === 0 && <p className="bd-collection-empty">{found?.length ? 'Quem você buscou já é convidado.' : 'Ninguém com esse nome no servidor.'}</p>}
      {candidates && candidates.length > 0 && <div className="bd-own-vip-found">{candidates.map((person) => <article key={person.id} className="bd-collection-item" aria-label={person.name}><div className="bd-item-row">
        <div className="bd-item-heading"><strong>{person.name}</strong><small>{person.username}</small></div>
        <div className="bd-item-actions"><button type="button" className="is-quiet" aria-label={`Convidar ${person.name}`} disabled={busy} onClick={() => access(person, true)}><UserPlus /> Convidar</button></div>
      </div></article>)}</div>}
      <footer>{error ? <span role="status">{error}</span> : searching ? <span role="status">Buscando…</span> : status}</footer>
    </form>
  </section>;
}
