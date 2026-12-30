import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Trash2 } from 'lucide-react';
import { describeError } from './api';
import { PublishPanel } from './BotActions';
import { useDashboardContext } from './dashboardContext';
import { SearchPicker, useMemberSearch } from './pickers';
import { SelectField, type SelectOption } from './SelectField';

type Person = { id: string; name: string; account: string };
type Coupon = { code: string; value: string; uses: number; maxUses?: number | null; expiresAt?: number | null; seller?: string | null };
type StoreState = { seller?: Person | null; receivers: Person[]; coupons: Coupon[]; selling: number };

const EMPTY = { code: '', discount: '', maxUses: '', days: '', sellerId: '' };

/** O /vendas pelo site: quem recebe, a publicação e os cupons. Os produtos ficam na página Produtos. */
export function StoreSection() {
  const { runAction } = useDashboardContext();
  const id = useId();
  const searchMembers = useMemberSearch();
  const [store, setStore] = useState<StoreState | null>(null);
  const [busy, setBusy] = useState(true);
  const [status, setStatus] = useState({ card: '', text: '' });
  const [picked, setPicked] = useState('');
  const [coupon, setCoupon] = useState(EMPTY);
  const [owner, setOwner] = useState<SelectOption | null>(null);

  const run = useCallback(async (card: string, kind: string, payload: Record<string, string>, done = '') => {
    setBusy(true); setStatus({ card, text: 'Consultando o bot…' });
    try { setStore(JSON.parse(await runAction(kind, payload)) as StoreState); setStatus({ card, text: done }); return true; }
    catch (reason) { setStatus({ card, text: describeError(reason) }); return false; }
    finally { setBusy(false); }
  }, [runAction]);
  useEffect(() => { void run('', 'store', {}); }, [run]);

  if (!store) return <><p role="status">{status.text}</p>{!busy && <button type="button" className="bd-button bd-button--quiet" onClick={() => void run('', 'store', {})}>Tentar de novo</button>}</>;
  const { seller, receivers, coupons, selling } = store;
  const statusOf = (card: string) => (status.card === card ? status.text : '');
  const receiver = picked || (receivers.some((person) => person.id === seller?.id) ? seller!.id : '');
  const field = (key: keyof typeof EMPTY) => ({ id: `${id}-${key}`, value: coupon[key], disabled: busy, autoComplete: 'off', onChange: (event: { target: { value: string } }) => setCoupon({ ...coupon, [key]: event.target.value }) });
  const addCoupon = async (event: FormEvent) => { event.preventDefault(); if (await run('coupon', 'store-coupon', coupon, 'Cupom criado.')) { setCoupon(EMPTY); setOwner(null); } };

  return <>
    <section className="bd-editor" aria-label="Quem recebe" aria-busy={busy}>
      <header><div><h2>Quem recebe</h2><small>{!seller ? 'Ninguém ainda. A loja só vende depois que você escolher.' : seller.account ? `${seller.name}, pelo ${seller.account}.` : `${seller.name} não tem mais uma conta conectada. A loja está sem receber.`}</small></div></header>
      {receivers.length === 0 ? <p className="bd-guidance">Conecte antes uma conta com confirmação automática na página <Link to="../pix">Pix</Link>.</p>
        : <form onSubmit={(event) => { event.preventDefault(); void run('receiver', 'store-receiver', { userId: receiver }, 'Conta escolhida.'); }}>
          <div className="bd-field"><label htmlFor={`${id}-receiver`}>Conta que recebe as vendas da loja</label>
            <SelectField id={`${id}-receiver`} label="Conta que recebe as vendas da loja" value={receiver} placeholder="Escolha a conta" disabled={busy} onChange={setPicked}
              options={receivers.map((person) => ({ value: person.id, label: `${person.name} · ${person.account}` }))} /></div>
          <footer><span role="status">{statusOf('receiver')}</span><button type="submit" disabled={busy || !receiver || receiver === seller?.id}>Salvar</button></footer>
        </form>}
    </section>
    <section className="bd-editor" aria-label="Mensagem da loja">
      <PublishPanel kind="store-panel" label="Publicar a loja" note
        description={`A mensagem em que os clientes escolhem, pagam e recebem. ${selling === 0 ? 'Nenhum produto à venda ainda: ligue na página Produtos, no botão Loja.' : `${selling} ${selling === 1 ? 'produto à venda' : 'produtos à venda'}. Mudar os produtos não pede publicar de novo.`}`} />
    </section>
    <section className="bd-editor" aria-label="Cupons" aria-busy={busy}>
      <header><div><h2>Cupons</h2><small>Cada pessoa usa cada cupom uma vez.</small></div></header>
      {coupons.length > 0 && <div className="bd-collection-list">{coupons.map(({ code, value, uses, maxUses, expiresAt, seller: earns }) => <article key={code} className="bd-collection-item" aria-label={code}><div className="bd-item-row">
        <div className="bd-item-heading"><strong>{code}</strong><small>{value} de desconto · {maxUses ? `${uses} de ${maxUses} usos` : uses === 1 ? '1 uso' : `${uses} usos`}{expiresAt && ` · ${expiresAt < Date.now() ? 'venceu em' : 'até'} ${new Date(expiresAt).toLocaleDateString('pt-BR')}`}{earns && ` · comissão para ${earns}`}</small></div>
        <div className="bd-item-actions"><button type="button" className="is-danger" aria-label={`Apagar ${code}`} disabled={busy} onClick={() => { if (window.confirm(`Apagar o cupom ${code}?`)) void run('coupon', 'store-coupon-delete', { code }, 'Cupom apagado.'); }}><Trash2 /></button></div>
      </div></article>)}</div>}
      <form onSubmit={addCoupon}>
        <div className="bd-editor-grid">
          <div className="bd-field"><label htmlFor={`${id}-code`}>Código</label><input {...field('code')} required maxLength={20} placeholder="NATAL10" /></div>
          <div className="bd-field"><label htmlFor={`${id}-discount`}>Desconto</label><input {...field('discount')} required maxLength={12} placeholder="10% ou 5,00" /></div>
          <div className="bd-field"><label htmlFor={`${id}-maxUses`}>Limite de usos (opcional)</label><input {...field('maxUses')} inputMode="numeric" pattern="[0-9]*" maxLength={6} placeholder="Sem limite" /></div>
          <div className="bd-field"><label htmlFor={`${id}-days`}>Validade em dias (opcional)</label><input {...field('days')} inputMode="numeric" pattern="[0-9]*" maxLength={3} placeholder="Não vence" /></div>
          <div className="bd-field bd-field--wide"><span>Vendedor do cupom (opcional)</span>
            <SearchPicker key={coupons.length} label="Vendedor do cupom (opcional)" value={owner} disabled={busy} search={searchMembers} onChange={(option) => { setOwner(option); setCoupon({ ...coupon, sellerId: option?.value ?? '' }); }} />
            <small>As vendas com este cupom contam para a comissão da pessoa.</small></div>
        </div>
        <footer><span role="status">{statusOf('coupon')}</span><button type="submit" disabled={busy}>Criar cupom</button></footer>
      </form>
    </section>
  </>;
}
