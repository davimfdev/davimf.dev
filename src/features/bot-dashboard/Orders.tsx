import { useId, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Check, RefreshCw, Send, Undo2 } from 'lucide-react';
import { money, moment } from './format';
import { useBot } from './useBot';

type Row = {
  id: string; items: string[]; cents: number; at: number; status: 'pending' | 'paid' | 'cancelled' | 'refunded'; delivery: '' | 'sending' | 'failed' | 'manual' | 'done';
  refundedCents: number; disputed: boolean; buyer?: { id: string; name: string } | null;
};
type Page = { orders: Row[]; total: number; pageSize: number; toHand: number; buyer?: string | null };
type Order = Row & {
  seller: string; discountCents: number; coupon?: string | null; chargedCents: number; paidAt?: number | null; gateway: string; feeCents?: number | null; netCents: number;
  byHand: boolean; handedBy?: string | null; nextTryAt?: number | null; commission?: { name: string; cents: number } | null;
  canResend: boolean; canCheck: boolean; canRefund: boolean; canRecord: boolean; events: Array<{ at: number; text: string; by?: string | null }>; done: string;
};

const FILTERS = [
  { key: 'all', label: 'Todos' }, { key: 'manual', label: 'Para entregar à mão' }, { key: 'handed', label: 'Já entregues à mão' }, { key: 'failed', label: 'Envio com problema' },
  { key: 'waiting', label: 'Esperando pagamento' }, { key: 'paid', label: 'Pagos' }, { key: 'refunded', label: 'Com devolução' }, { key: 'disputed', label: 'Contestados' },
];
const DELIVERY = { '': '', sending: 'Enviando', failed: 'Envio falhou', manual: 'Falta entregar à mão', done: 'Entregue' };
const products = (order: Row) => order.items.join(', ') || 'Venda sem produtos informados';

function payment({ status, disputed, refundedCents }: Row) {
  if (status !== 'paid') return { pending: 'Esperando pagamento', cancelled: 'Cancelado', refunded: 'Devolvido' }[status];
  return disputed ? 'Pago, contestado' : refundedCents > 0 ? 'Pago, devolvido em parte' : 'Pago';
}

function Tags({ order }: { order: Row }) {
  const { status, delivery, disputed } = order;
  return <span className="bd-order-tags">
    <span data-tone={disputed ? 'danger' : status === 'paid' ? 'ok' : undefined}>{payment(order)}</span>
    {delivery && <span data-tone={delivery === 'failed' ? 'danger' : delivery === 'done' ? 'ok' : 'wait'}>{DELIVERY[delivery]}</span>}
  </span>;
}

/** Cada venda da loja, do /pix e do /orçamento, com o pagamento separado da entrega. */
export function OrdersSection() {
  const [params, setParams] = useSearchParams();
  const id = params.get('pedido');
  if (id) return <OrderDetail key={id} id={id} onBack={() => { params.delete('pedido'); setParams(params); }} />;
  return <OrderList params={params} setParams={setParams} />;
}

function OrderList({ params, setParams }: { params: URLSearchParams; setParams: (next: URLSearchParams) => void }) {
  const filter = params.get('filtro') ?? 'all';
  const buyerId = params.get('cliente') ?? '';
  const page = Math.max(0, Number(params.get('pagina') ?? 1) - 1) || 0;
  const { data, busy, status, load } = useBot<Page>('orders', { filter, buyerId, page: String(page) });
  const go = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) if (value) next.set(key, value); else next.delete(key);
    setParams(next);
  };
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return <>
    <div className="bd-periods" role="group" aria-label="Mostrar">
      {FILTERS.map(({ key, label }) => <button key={key} type="button" className="bd-button bd-button--quiet" aria-pressed={filter === key} disabled={busy} onClick={() => go({ filtro: key === 'all' ? '' : key, pagina: '' })}>
        {label}{key === 'manual' && !!data?.toHand && ` (${data.toHand})`}</button>)}
    </div>
    {buyerId && <p className="bd-order-buyer">Só os pedidos de <Link to={`../customers?cliente=${buyerId}`}>{data?.buyer ?? 'um cliente'}</Link>. <button type="button" className="bd-link" onClick={() => go({ cliente: '', pagina: '' })}>Ver de todos</button></p>}
    <section className="bd-editor bd-collection" aria-label="Pedidos" aria-busy={busy}>
      <header><div><h2>{FILTERS.find(({ key }) => key === filter)?.label ?? 'Pedidos'}</h2></div><span>{data ? `${data.total.toLocaleString('pt-BR')} ${data.total === 1 ? 'pedido' : 'pedidos'}` : ''}</span></header>
      <div className="bd-collection-list">
        {data?.orders.length === 0 && <p className="bd-collection-empty">Nenhum pedido aqui.</p>}
        {data?.orders.map((order) => <button key={order.id} type="button" className="bd-collection-item bd-order" onClick={() => go({ pedido: order.id })}>
          <span className="bd-item-heading"><strong>{products(order)}</strong><small>{[order.buyer?.name, moment(order.at)].filter(Boolean).join(' · ')}</small><Tags order={order} /></span>
          <b>{money(order.cents)}</b>
        </button>)}
      </div>
      <div className="bd-card-actions">
        <button type="button" className="bd-button bd-button--quiet" disabled={busy || page === 0} onClick={() => go({ pagina: String(page) })}>Anterior</button>
        <button type="button" className="bd-button bd-button--quiet" disabled={busy || page >= pages - 1} onClick={() => go({ pagina: String(page + 2) })}>Próxima</button>
        <button type="button" className="bd-button bd-button--quiet" disabled={busy} onClick={() => void load()}><RefreshCw /> Atualizar</button>
        <span role="status">{status || (data ? `Página ${page + 1} de ${pages}` : '')}</span>
      </div>
    </section>
  </>;
}

function OrderDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const field = useId();
  const { data: order, busy, status, run, load } = useBot<Order>('order', { id });
  const [recording, setRecording] = useState(false);
  const [value, setValue] = useState('');
  const act = (kind: string, input: Record<string, string> = {}) => run(kind, { id, ...input }, (next) => next.done);
  const back = <button type="button" className="bd-button bd-button--quiet bd-order-back" onClick={onBack}><ArrowLeft /> Pedidos</button>;
  if (!order) return <>{back}<p role="status">{status}</p>{!busy && <button type="button" className="bd-button bd-button--quiet" onClick={() => void load()}>Tentar de novo</button>}</>;
  const paid = order.status === 'paid';
  const record = async (event: FormEvent) => { event.preventDefault(); if (await act('order-refund-record', { value })) { setRecording(false); setValue(''); } };
  const refund = () => {
    if (window.confirm(`Devolver ${money(order.chargedCents)}${order.buyer ? ` para ${order.buyer.name}` : ''}? O valor inteiro sai da conta de ${order.seller} no ${order.gateway}. Não dá para desfazer.`)) void act('order-refund');
  };

  return <>
    {back}
    <section className="bd-editor" aria-label={`Pedido ${order.id}`} aria-busy={busy}>
      <header><div><h2>{products(order)}</h2><small>Pedido {order.id} · {moment(order.at)}</small><Tags order={order} /></div></header>
      <dl className="bd-figures">
        <div><dt>Valor</dt><dd>{money(order.cents)}</dd></div>
        {order.paidAt && <>
          <div><dt>Taxa do serviço</dt><dd>{order.feeCents == null ? <small>Ainda não informada</small> : money(order.feeCents)}</dd></div>
          {order.refundedCents > 0 && <div><dt>Devolvido</dt><dd>{money(order.refundedCents)}</dd></div>}
          <div><dt>Sobrou</dt><dd>{money(order.netCents)}</dd></div>
        </>}
      </dl>
      <dl className="bd-order-facts">
        {order.buyer && <div><dt>Cliente</dt><dd><Link to={`../customers?cliente=${order.buyer.id}`}>{order.buyer.name}</Link></dd></div>}
        <div><dt>Quem recebeu</dt><dd>{order.seller}{order.gateway && `, pelo ${order.gateway}`}</dd></div>
        {order.discountCents > 0 && <div><dt>Desconto</dt><dd>{money(order.discountCents)}{order.coupon && `, cupom ${order.coupon}`}</dd></div>}
        {order.handedBy && <div><dt>Entregue à mão por</dt><dd>{order.handedBy}</dd></div>}
        {order.delivery === 'sending' && !!order.nextTryAt && order.nextTryAt > Date.now() && <div><dt>Próxima tentativa de envio</dt><dd>{moment(order.nextTryAt)}</dd></div>}
        {order.commission && <div><dt>Comissão</dt><dd>{money(order.commission.cents)} para {order.commission.name}</dd></div>}
      </dl>
      <div className="bd-card-actions">
        {paid && order.byHand && (order.handedBy
          ? <button type="button" className="bd-button bd-button--quiet" disabled={busy} onClick={() => void act('order-handed', { handed: '0' })}>Desmarcar entrega</button>
          : <button type="button" className="bd-button bd-button--primary" disabled={busy} onClick={() => void act('order-handed', { handed: '1' })}><Check /> Marcar como entregue</button>)}
        {order.canResend && <button type="button" className="bd-button bd-button--quiet" disabled={busy} onClick={() => void act('order-resend')}><Send /> Reenviar</button>}
        {order.canCheck && <button type="button" className="bd-button bd-button--quiet" disabled={busy} onClick={() => void act('order-check')}><RefreshCw /> Conferir pagamento</button>}
        {order.canRefund && <button type="button" className="bd-button bd-button--quiet is-danger" disabled={busy} onClick={refund}><Undo2 /> Devolver o dinheiro</button>}
        {order.canRecord && <button type="button" className="bd-button bd-button--quiet" aria-expanded={recording} disabled={busy} onClick={() => setRecording(!recording)}>Já devolvi por fora</button>}
        <span role="status">{status}</span>
      </div>
      {recording && order.canRecord && <form onSubmit={record}>
        <div className="bd-field"><label htmlFor={field}>Quanto foi devolvido no total (R$)</label>
          <input id={field} inputMode="decimal" maxLength={15} autoComplete="off" placeholder={`Vazio: tudo, ${money(order.cents)}`} value={value} disabled={busy} onChange={(event) => setValue(event.target.value)} />
          <small>O bot só anota, não move dinheiro. Devolver tudo tira o cargo que o pedido deu e o conteúdo some de Minhas compras.</small></div>
        <footer><button type="button" className="is-quiet" disabled={busy} onClick={() => setRecording(false)}>Cancelar</button><button type="submit" disabled={busy}>Registrar</button></footer>
      </form>}
    </section>
    {order.events.length > 0 && <section className="bd-editor" aria-label="Histórico"><header><div><h2>Histórico</h2></div></header>
      <ol className="bd-timeline">{order.events.map(({ at, text, by }, index) => <li key={index}><span>{text}{by && ` · ${by}`}</span><time dateTime={new Date(at).toISOString()}>{moment(at)}</time></li>)}</ol>
    </section>}
  </>;
}
