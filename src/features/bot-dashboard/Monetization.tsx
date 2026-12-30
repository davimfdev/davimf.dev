import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { describeError } from './api';
import { useDashboardContext } from './dashboardContext';

type Person = { id: string; name: string };
/** Um benefício vendido, ou um VIP que a equipe deu (`granted`), que não tem id nem pedido. */
type Active = { id?: number; user: Person; name: string; kind: string; expiresAt?: number | null; subscribed?: boolean; granted?: boolean };
type Sold = {
  id: number; user: Person; name: string; quantity: number; status: 'pending' | 'active' | 'failed' | 'handled' | 'revoking' | 'revoked'; type: 'grant' | 'renewal' | 'upgrade';
  order: string; cents: number; expiresAt?: number | null; problem?: string | null; attention: boolean; createdAt: number;
};
type State = { active: Active[]; history: Sold[] };

const DAY = 86_400_000;
const STATUS = { pending: 'Entregando', active: 'Entregue', failed: 'Não entregue', handled: 'Resolvido pela equipe', revoking: 'Retirando', revoked: 'Retirado' };
const TYPE = { grant: 'Compra', renewal: 'Renovação', upgrade: 'Upgrade' };
const money = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const day = (at: number) => new Date(at).toLocaleDateString('pt-BR');

/** O que a loja vendeu e o bot entregou sozinho: quem tem, o que vence e o que precisa de alguém. */
export function MonetizationSection() {
  const { runAction } = useDashboardContext();
  const [state, setState] = useState<State | null>(null);
  const [busy, setBusy] = useState(true);
  const [status, setStatus] = useState('');
  const run = useCallback(async (kind: string, payload: Record<string, string>, done = '') => {
    setBusy(true); setStatus('Consultando o bot…');
    try { setState(JSON.parse(await runAction(kind, payload)) as State); setStatus(done); }
    catch (reason) { setStatus(describeError(reason)); }
    finally { setBusy(false); }
  }, [runAction]);
  useEffect(() => { void run('benefits', {}); }, [run]);

  if (!state) return <><p role="status">{status}</p>{!busy && <button type="button" className="bd-button bd-button--quiet" onClick={() => void run('benefits', {})}>Tentar de novo</button>}</>;
  const { active, history } = state;
  const now = Date.now();
  const attention = history.filter((sold) => sold.attention);
  const ending = active.filter(({ expiresAt }) => expiresAt && expiresAt - now < 7 * DAY);
  const recent = history.filter(({ createdAt }) => now - createdAt < 30 * DAY);
  const revoke = (id: number, name: string, user: Person) => {
    if (window.confirm(`Retirar "${name}" de ${user.name}? O bot não devolve o dinheiro: faça isso no serviço de pagamento.`)) void run('benefit-revoke', { id: String(id) }, 'Benefício retirado.');
  };

  return <>
    <p className="bd-guidance">Crie os planos na página <Link to="../vip">VIP</Link> e ponha cada um à venda na página <Link to="../products">Produtos</Link>, no botão Loja.</p>
    <p role="status">{status}</p>
    <section className="bd-editor" aria-label="Resumo" aria-busy={busy}>
      <dl className="bd-figures">
        <div><dt>Ativos agora</dt><dd>{active.length}</dd></div>
        <div><dt>Vencem em 7 dias</dt><dd>{ending.length}</dd></div>
        <div><dt>Renovações em 30 dias</dt><dd>{recent.filter(({ type, status: is }) => type === 'renewal' && is === 'active').length}</dd></div>
        <div><dt>Precisam de você</dt><dd>{attention.length}</dd></div>
      </dl>
    </section>
    {attention.length > 0 && <section className="bd-editor bd-collection" aria-label="Precisam de você" aria-busy={busy}>
      <header><div><h2>Precisam de você</h2><small>O bot não resolve estes sozinho.</small></div></header>
      <div className="bd-collection-list">{attention.map(({ id, name, user, order, problem, status: is }) => <article key={id} className="bd-collection-item" aria-label={`${name} de ${user.name}`}><div className="bd-item-row">
        <div className="bd-item-heading"><strong>{name} · {user.name}</strong><small>{STATUS[is]} · pedido {order}</small>{problem && <small>{problem}</small>}</div>
        <div className="bd-item-actions">
          {is === 'failed' && <button type="button" disabled={busy} onClick={() => void run('benefit-retry', { id: String(id) }, 'Pedido ao bot para tentar de novo.')}>Tentar de novo</button>}
          <button type="button" className="is-quiet" disabled={busy} onClick={() => void run('benefit-resolve', { id: String(id) }, 'Marcado como resolvido.')}>Já resolvi</button>
          {is === 'active' && <button type="button" className="is-danger" disabled={busy} onClick={() => revoke(id, name, user)}>Retirar</button>}
        </div>
      </div></article>)}</div>
    </section>}
    <section className="bd-editor bd-collection" aria-label="Quem tem agora" aria-busy={busy}>
      <header><div><h2>Quem tem agora</h2><small>VIPs e cargos, do que vence primeiro ao permanente.</small></div></header>
      <div className="bd-collection-list">
        {active.length === 0 && <p className="bd-collection-empty">Ninguém tem um benefício ativo.</p>}
        {[...active].sort((a, b) => (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity) || 0).map(({ id, user, name, expiresAt, subscribed, granted }) => <article key={id ?? `vip-${user.id}`} className="bd-collection-item" aria-label={`${name} de ${user.name}`}><div className="bd-item-row">
          <div className="bd-item-heading"><strong>{user.name}</strong><small>{name} · {expiresAt ? `vence em ${day(expiresAt)}` : 'permanente'}{subscribed && ' · assinatura'}{granted && ' · dado pela equipe'}</small></div>
          {id !== undefined && <div className="bd-item-actions"><button type="button" className="is-danger" aria-label={`Retirar ${name} de ${user.name}`} disabled={busy} onClick={() => revoke(id, name, user)}>Retirar</button></div>}
        </div></article>)}
      </div>
    </section>
    <section className="bd-editor" aria-label="Histórico" aria-busy={busy}>
      <header><div><h2>Histórico</h2><small>As últimas 100 entregas.</small></div></header>
      {history.length === 0 ? <p className="bd-guidance">Nada vendido ainda.</p> : <table className="bd-figures-table">
        <thead><tr><th scope="col">Benefício</th><th scope="col">Situação</th><th scope="col">Valor</th></tr></thead>
        <tbody>{[...history].sort((a, b) => b.id - a.id).map(({ id, name, quantity, user, type, status: is, cents, createdAt }) => <tr key={id}>
          <td>{quantity > 1 && `${quantity}x `}{name} · {user.name}</td><td>{TYPE[type]} em {day(createdAt)} · {STATUS[is]}</td><td>{money(cents)}</td></tr>)}</tbody>
      </table>}
    </section>
    <p className="bd-guidance">Pagamentos devolvidos no Mercado Pago e no Asaas são percebidos em até 12 horas, e o benefício sai sozinho. PushinPay e MisticPay não avisam o bot: retire aqui quando devolver o dinheiro.</p>
  </>;
}
