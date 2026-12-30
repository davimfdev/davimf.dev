import { useId, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Receipt } from 'lucide-react';
import { money, moment } from './format';
import { SearchPicker, useMemberSearch } from './pickers';
import { useBot } from './useBot';

type Customer = { id: string; name: string; purchases: number; spentCents: number; lastAt?: number | null };
type Profile = Customer & { contact: string; note: string };

const purchases = (count: number) => (count === 1 ? '1 compra' : `${count.toLocaleString('pt-BR')} compras`);

/** Quem já comprou, com o contato e a anotação que a equipe guardou. */
export function CustomersSection() {
  const [params, setParams] = useSearchParams();
  const id = params.get('cliente');
  if (id) return <CustomerDetail key={id} id={id} onBack={() => setParams({})} />;
  return <CustomerList onOpen={(cliente) => setParams({ cliente })} />;
}

function CustomerList({ onOpen }: { onOpen: (id: string) => void }) {
  const { data, busy, status, load } = useBot<{ customers: Customer[] }>('customers');
  const searchMembers = useMemberSearch();
  return <>
    <section className="bd-editor" aria-label="Procurar ou cadastrar"><header><div><h2>Procurar ou cadastrar</h2><small>Serve também para quem ainda não comprou.</small></div></header>
      <div className="bd-field"><SearchPicker label="Membro do servidor" value={null} search={searchMembers} onChange={(option) => { if (option) onOpen(option.value); }} /></div></section>
    <section className="bd-editor bd-collection" aria-label="Clientes" aria-busy={busy}>
      <header><div><h2>Clientes</h2><small>De quem mais gastou para quem menos.</small></div><span>{data?.customers.length ?? ''}</span></header>
      <div className="bd-collection-list">
        {status && <p role="status" className="bd-collection-empty">{status}</p>}
        {!data && !busy && <button type="button" className="bd-button bd-button--quiet" onClick={() => void load()}>Tentar de novo</button>}
        {data?.customers.length === 0 && <p className="bd-collection-empty">Ninguém comprou ainda.</p>}
        {data?.customers.map(({ id, name, purchases: count, spentCents, lastAt }) => <button key={id} type="button" className="bd-collection-item bd-order" onClick={() => onOpen(id)}>
          <span className="bd-item-heading"><strong>{name}</strong><small>{purchases(count)}{lastAt && ` · última em ${moment(lastAt)}`}</small></span><b>{money(spentCents)}</b>
        </button>)}
      </div>
    </section>
  </>;
}

function CustomerDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const { data, busy, status, run, load } = useBot<Profile>('customer', { userId: id });
  const back = <button type="button" className="bd-button bd-button--quiet bd-order-back" onClick={onBack}><ArrowLeft /> Clientes</button>;
  if (!data) return <>{back}<p role="status">{status}</p>{!busy && <button type="button" className="bd-button bd-button--quiet" onClick={() => void load()}>Tentar de novo</button>}</>;
  return <>
    {back}
    <section className="bd-editor" aria-label={data.name} aria-busy={busy}>
      <header><div><h2>{data.name}</h2></div><Link className="bd-button bd-button--quiet" to={`../orders?cliente=${id}`}><Receipt /> Ver pedidos</Link></header>
      <dl className="bd-figures">
        <div><dt>Compras</dt><dd>{data.purchases.toLocaleString('pt-BR')}</dd></div>
        <div><dt>Total gasto</dt><dd>{money(data.spentCents)}</dd></div>
        {data.lastAt && <div><dt>Última compra</dt><dd>{new Date(data.lastAt).toLocaleDateString('pt-BR')}</dd></div>}
      </dl>
      <ProfileForm initial={data} busy={busy} status={status} onSubmit={(draft) => void run('customer-save', { userId: id, ...draft }, 'Cadastro salvo.')} />
    </section>
  </>;
}

function ProfileForm({ initial, busy, status, onSubmit }: { initial: Profile; busy: boolean; status: string; onSubmit: (draft: { contact: string; note: string }) => void }) {
  const id = useId();
  const [draft, setDraft] = useState({ contact: initial.contact, note: initial.note });
  const submit = (event: FormEvent) => { event.preventDefault(); onSubmit(draft); };
  return <form onSubmit={submit}>
    <div className="bd-editor-grid"><div className="bd-field bd-field--wide"><label htmlFor={`${id}-contact`}>Contato</label>
      <input id={`${id}-contact`} maxLength={200} autoComplete="off" placeholder="E-mail, telefone ou outro" value={draft.contact} disabled={busy} onChange={(event) => setDraft({ ...draft, contact: event.target.value })} /></div>
    <div className="bd-field bd-field--wide"><label htmlFor={`${id}-note`}>Anotação</label>
      <textarea id={`${id}-note`} maxLength={1000} value={draft.note} disabled={busy} onChange={(event) => setDraft({ ...draft, note: event.target.value })} />
      <small>Os dois ficam criptografados e só a equipe vê.</small></div></div>
    <footer><span role="status">{status}</span><button type="submit" disabled={busy}>Salvar</button></footer>
  </form>;
}
