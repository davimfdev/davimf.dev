import { useId, useState, type FormEvent } from 'react';
import { money } from './format';
import { SearchPicker, useMemberSearch } from './pickers';
import type { SelectOption } from './SelectField';
import { useBot } from './useBot';

type Seller = { id: string; name: string; percent?: string | null; sales: number; soldCents: number; earnedCents: number; paidCents: number; owedCents: number };
type State = { percent: string; sellers: Seller[] };

/** Quanto cada vendedor tem a receber. O bot só conta: quem paga é a loja, por fora. */
export function CommissionsSection() {
  const { data, busy, status, run, load } = useBot<State>('commissions');
  const searchMembers = useMemberSearch();
  const [open, setOpen] = useState<string | null>(null);
  const [person, setPerson] = useState<SelectOption | null>(null);
  if (!data) return <><p role="status">{status}</p>{!busy && <button type="button" className="bd-button bd-button--quiet" onClick={() => void load()}>Tentar de novo</button>}</>;
  const save = async (percent: string, userId = '') => { if (await run('commission-rate', { percent, userId }, 'Porcentagem salva. Vale para as próximas vendas.')) { setOpen(null); setPerson(null); } };

  return <>
    <section className="bd-editor" aria-label="Porcentagem geral" aria-busy={busy}>
      <header><div><h2>Porcentagem geral</h2><small>Vendas do /pix e do /orçamento contam para quem cobrou. As da loja contam para o dono do cupom usado.</small></div></header>
      <RateForm key={data.percent} label="Comissão de quem não tem uma própria (%)" hint="Vazio: sem comissão." initial={data.percent === '0' ? '' : data.percent} busy={busy} onSubmit={(percent) => void save(percent)} />
    </section>
    <p className="bd-order-buyer" role="status">{status}</p>
    <section className="bd-editor bd-collection" aria-label="Vendedores" aria-busy={busy}>
      <header><div><h2>Vendedores</h2><small>Já sem as devoluções. O bot não transfere a comissão: pague por fora e marque aqui.</small></div></header>
      <div className="bd-collection-list">
        {data.sellers.length === 0 && <p className="bd-collection-empty">Nenhuma venda com comissão ainda.</p>}
        {data.sellers.map((seller) => <article key={seller.id} className="bd-collection-item" aria-label={seller.name}>
          <div className="bd-item-row">
            <div className="bd-item-heading"><strong>{seller.name}</strong><small>{seller.percent == null ? `${data.percent}%, a geral` : `${seller.percent}%`} · {seller.sales} {seller.sales === 1 ? 'venda' : 'vendas'} · {money(seller.soldCents)} vendidos</small>
              <small>Ganhou {money(seller.earnedCents)} · já pago {money(seller.paidCents)}</small></div>
            <div className="bd-item-actions">
              <button type="button" className="is-quiet" aria-expanded={open === seller.id} disabled={busy} onClick={() => setOpen(open === seller.id ? null : seller.id)}>Porcentagem</button>
              {seller.owedCents > 0 && <button type="button" disabled={busy} onClick={() => {
                if (window.confirm(`Marcar ${money(seller.owedCents)} como pagos a ${seller.name}? O bot não transfere: pague por fora antes.`)) void run('commission-pay', { userId: seller.id, cents: String(seller.owedCents) }, 'Comissão marcada como paga.');
              }}>Pagar {money(seller.owedCents)}</button>}
            </div>
          </div>
          {open === seller.id && <RateForm label={`Comissão de ${seller.name} (%)`} hint="Vazio: volta para a geral." initial={seller.percent ?? ''} busy={busy} onSubmit={(percent) => void save(percent, seller.id)} />}
        </article>)}
      </div>
    </section>
    <section className="bd-editor" aria-label="Porcentagem própria">
      <header><div><h2>Porcentagem própria</h2><small>Para quem ainda não está na lista.</small></div></header>
      <div className="bd-field"><SearchPicker key={person ? 'on' : 'off'} label="Vendedor" value={person} disabled={busy} search={searchMembers} onChange={setPerson} /></div>
      {person && <RateForm key={person.value} label={`Comissão de ${person.label} (%)`} hint="" initial="" busy={busy} required onSubmit={(percent) => void save(percent, person.value)} />}
    </section>
  </>;
}

function RateForm({ label, hint, initial, busy, required, onSubmit }: { label: string; hint: string; initial: string; busy: boolean; required?: boolean; onSubmit: (percent: string) => void }) {
  const id = useId();
  const [percent, setPercent] = useState(initial);
  const submit = (event: FormEvent) => { event.preventDefault(); onSubmit(percent.trim()); };
  return <form onSubmit={submit}>
    <div className="bd-field"><label htmlFor={id}>{label}</label>
      <input id={id} required={required} inputMode="decimal" pattern="\d{1,2}([.,]\d{1,2})?" title="Um número como 10 ou 7,5" maxLength={5} autoComplete="off" placeholder="10 ou 7,5" value={percent} disabled={busy} onChange={(event) => setPercent(event.target.value)} />
      {hint && <small>{hint}</small>}</div>
    <footer><button type="submit" disabled={busy || percent.trim() === initial}>Salvar</button></footer>
  </form>;
}
