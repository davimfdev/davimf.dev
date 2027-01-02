import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AutoRenewForm } from '../features/bot-plans/AutoRenewForm';
import { BotSetup } from '../features/bot-plans/BotSetup';
import { CHARGE_LABEL, formatDay, plansApi, STATUS_LABEL, type Contract, type PlanCatalog, type Quote } from '../features/bot-plans/api';
import { ApiError, formatMoney } from '../features/checkout/api';
import { CheckoutModal } from '../features/checkout/CheckoutModal';

const LIVE = ['TRIAL', 'ACTIVE', 'PAST_DUE'];
const METHOD: Record<string, string> = { pix: 'Pix', card: 'Cartão', boleto: 'Boleto', subscription: 'Renovação automática' };

function dueLine(contract: Contract): string {
  const day = formatDay(contract.periodEnd);
  switch (contract.status) {
    case 'PENDING': return 'O bot é liberado assim que o pagamento for confirmado.';
    case 'TRIAL': return `O teste termina em ${day}.`;
    case 'PAST_DUE': return `Venceu em ${day}. O bot continua até ${formatDay(contract.graceEndsAt)}.`;
    case 'SUSPENDED': return 'O bot está parado. Pague para voltar com as mesmas configurações.';
    case 'CANCELLED': return 'O bot está parado. Você pode assinar de novo pelo preço atual.';
    default: return contract.cancelAtPeriodEnd ? `Cancelada. Vale até ${day}.` : contract.autoRenew || contract.nextAmountCents === 0 ? `Renova sozinha em ${day}.` : `Vence em ${day}.`;
  }
}

export default function MyBots() {
  const [contracts, setContracts] = useState<Contract[] | null>(null);
  const [catalog, setCatalog] = useState<PlanCatalog | null>(null);
  const [state, setState] = useState<'ready' | 'unauthorized' | 'error'>('ready');

  const load = useCallback(async () => {
    try { setContracts(await plansApi.contracts()); setState('ready'); }
    catch (error) { setState(error instanceof ApiError && error.status === 401 ? 'unauthorized' : 'error'); }
  }, []);
  useEffect(() => { void load(); plansApi.catalog().then(setCatalog).catch(() => {}); }, [load]);

  return (
    <div className="container mx-auto px-4 py-12 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-display font-bold text-fg">Assinatura do bot</h1>
        <Link to="/bots" className="btn-secondary text-sm py-2 px-4">Nova assinatura</Link>
      </div>
      {state === 'unauthorized' && <p className="mt-8 text-fg-muted">Entre com o Discord para ver suas assinaturas. <a className="underline text-fg" href="/api/dashboard-login?returnTo=/my-bots">Entrar</a></p>}
      {state === 'error' && <p role="alert" className="mt-8 text-danger">Não foi possível carregar. <button type="button" className="underline" onClick={() => void load()}>Tentar novamente</button></p>}
      {state === 'ready' && !contracts && <p role="status" className="mt-8 text-fg-muted">Carregando…</p>}
      {contracts?.length === 0 && <p className="mt-8 text-fg-muted">Você ainda não tem assinatura. <Link className="underline text-fg" to="/bots">Monte a sua</Link>.</p>}
      <div className="flex flex-col gap-6 mt-8">
        {contracts?.map((contract) => <ContractCard key={contract.id} contract={contract} catalog={catalog} reload={load} />)}
      </div>
    </div>
  );
}

type Checkout = { kind: 'period' | 'upgrade'; modules: string[]; totalCents: number };

function ContractCard({ contract, catalog, reload }: { contract: Contract; catalog: PlanCatalog | null; reload: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [checkout, setCheckout] = useState<Checkout | null>(null);
  const [adding, setAdding] = useState<{ code: string; label: string; quote: Quote } | null>(null);
  const [renewing, setRenewing] = useState(false);
  const live = LIVE.includes(contract.status);
  const unpaid = contract.status === 'TRIAL' || contract.status === 'PENDING';
  const per = contract.interval === 'year' ? 'ano' : 'mês';
  const labelOf = (code: string) => catalog?.modules.find((module) => module.code === code)?.label ?? code;

  const run = async (action: () => Promise<unknown>, done = '') => {
    setBusy(true); setMessage('');
    try {
      const result = await action();
      setMessage(typeof result === 'string' ? result : done);
      await reload();
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Não foi possível concluir.'); }
    finally { setBusy(false); }
  };

  const add = (code: string) => run(async () => {
    if (unpaid) { await plansApi.addModules(contract.id, [code]); return `${labelOf(code)} adicionado.`; }
    setAdding({ code, label: labelOf(code), quote: await plansApi.upgradeQuote(contract.id, [code]) });
    return '';
  });

  const available = catalog?.modules.filter((module) => !contract.modules.some((owned) => owned.code === module.code)) ?? [];

  return (
    <section className="glass-panel p-6" aria-label={contract.guild?.name ?? 'Assinatura sem servidor'}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-fg">{contract.guild?.name ?? 'Servidor ainda não escolhido'}</h2>
          <p className="text-sm text-fg-muted mt-1">{contract.bot?.name ?? 'Sem bot cadastrado'}{contract.bot?.status === 'online' ? ' · online' : ''}</p>
        </div>
        <span className={`text-sm font-medium ${contract.status === 'ACTIVE' || contract.status === 'TRIAL' ? 'text-accent' : 'text-danger'}`}>{STATUS_LABEL[contract.status]}</span>
      </div>

      <p className="text-fg mt-4">{dueLine(contract)}</p>
      {Boolean(contract.nextAmountCents) && <p className="text-sm text-fg-muted">
        Próxima cobrança: {formatMoney(contract.nextAmountCents ?? 0)} por {per}
        {contract.promoPercent ? `, com ${contract.promoPercent}% de desconto${contract.promoCyclesLeft ? ` em mais ${contract.promoCyclesLeft} cobrança(s)` : ''}` : ''}
      </p>}

      <div className="flex flex-wrap gap-3 mt-4">
        {contract.canPay && contract.nextAmountCents !== null && <button type="button" disabled={busy} className="btn-primary text-sm py-2 px-4"
          onClick={() => setCheckout({ kind: 'period', modules: [], totalCents: contract.nextAmountCents ?? 0 })}>{contract.status === 'ACTIVE' || contract.status === 'PAST_DUE' ? 'Renovar' : 'Pagar'}</button>}
        {contract.autoRenew && <button type="button" disabled={busy} className="btn-secondary text-sm py-2 px-4" onClick={() => void run(() => plansApi.autoRenewOff(contract.id), 'Renovação automática desligada.')}>Desligar renovação automática</button>}
        {(contract.status === 'ACTIVE' || contract.status === 'TRIAL') && !contract.autoRenew && !contract.cancelAtPeriodEnd && !renewing && contract.nextAmountCents !== 0
          && <button type="button" className="btn-secondary text-sm py-2 px-4" onClick={() => setRenewing(true)}>Renovar automaticamente no cartão</button>}
        {contract.cancelAtPeriodEnd && live && <button type="button" disabled={busy} className="btn-secondary text-sm py-2 px-4" onClick={() => void run(() => plansApi.resume(contract.id), 'Cancelamento desfeito.')}>Desfazer cancelamento</button>}
        {contract.status !== 'CANCELLED' && !contract.cancelAtPeriodEnd && <button type="button" disabled={busy} className="text-sm text-fg-muted underline" onClick={() => {
          const text = contract.status === 'ACTIVE' || contract.status === 'TRIAL'
            ? `Cancelar? O bot funciona até ${formatDay(contract.periodEnd)} e nada mais é cobrado.` : 'Encerrar esta assinatura agora?';
          if (window.confirm(text)) void run(() => plansApi.cancel(contract.id), 'Assinatura cancelada.');
        }}>Cancelar assinatura</button>}
      </div>
      <p role="status" className="text-sm text-fg-muted mt-3">{message}</p>
      {renewing && !contract.autoRenew && <AutoRenewForm contract={contract} onClose={() => setRenewing(false)} onDone={() => { setRenewing(false); setMessage('Renovação automática ligada.'); void reload(); }} />}

      {live && <BotSetup contract={contract} busy={busy} run={run} />}

      <h3 className="font-semibold text-fg mt-6">Módulos</h3>
      <ul className="mt-2 divide-y divide-line">
        {contract.modules.map((module) => (
          <li key={module.code} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
            <span className="text-fg">{module.label}{module.removeAt && <small className="block text-fg-muted">Sai em {formatDay(module.removeAt)}. Sem reembolso do período já pago.</small>}</span>
            <span className="flex items-center gap-4 text-fg-muted">{formatMoney(module.priceCents)}
              {!module.required && !module.removeAt && contract.status !== 'CANCELLED' && <button type="button" disabled={busy} className="underline" aria-label={`Remover ${module.label}`} onClick={() => {
                const when = contract.status === 'ACTIVE' ? `Ele funciona até ${formatDay(contract.periodEnd)} e sai da próxima cobrança.` : 'Ele sai agora.';
                if (window.confirm(`Remover ${module.label}? ${when} Módulos que dependem dele saem junto. As configurações ficam guardadas.`)) void run(() => plansApi.changeModule(contract.id, 'remove', module.code), 'Módulo removido.');
              }}>Remover</button>}
              {module.keepable && <button type="button" disabled={busy} className="underline" aria-label={`Manter ${module.label}`} onClick={() => void run(() => plansApi.changeModule(contract.id, 'keep', module.code), 'Remoção desfeita.')}>Manter</button>}
            </span>
          </li>
        ))}
        {contract.granted.map((module) => <li key={`g-${module.code}`} className="flex justify-between py-3 text-sm text-fg"><span>{module.label}</span><span className="text-fg-muted">Liberado pelo suporte</span></li>)}
      </ul>
      {(contract.status === 'ACTIVE' || unpaid) && !contract.cancelAtPeriodEnd && available.length > 0 && (
        <div className="flex flex-wrap gap-2 mt-3">
          {available.map((module) => <button key={module.code} type="button" disabled={busy} className="btn-secondary text-sm py-1.5 px-4" onClick={() => void add(module.code)}>Adicionar {module.label}</button>)}
        </div>
      )}
      {adding && (
        <div className="border border-line rounded-lg p-4 mt-4 text-sm">
          <p className="text-fg">Adicionar {adding.quote.items.map((item) => labelOf(item.module)).join(' e ')}</p>
          <p className="text-fg-muted mt-1">
            {formatMoney(adding.quote.totalCents)} agora, pelos dias até {formatDay(contract.periodEnd)}. Depois, mais {formatMoney(adding.quote.items.reduce((sum, item) => sum + item.priceCents, 0))} por {per}.
          </p>
          <div className="flex gap-3 mt-3">
            <button type="button" disabled={busy} className="btn-primary text-sm py-2 px-4" onClick={() => {
              // Abaixo do mínimo do provedor, o módulo entra sem cobrança.
              if (adding.quote.totalCents < 100) void run(() => plansApi.checkout(contract.id, 'upgrade', [adding.code]), `${adding.label} adicionado.`).then(() => setAdding(null));
              else { setCheckout({ kind: 'upgrade', modules: [adding.code], totalCents: adding.quote.totalCents }); setAdding(null); }
            }}>Continuar</button>
            <button type="button" className="btn-secondary text-sm py-2 px-4" onClick={() => setAdding(null)}>Voltar</button>
          </div>
        </div>
      )}

      {contract.charges.length > 0 && (
        <details className="mt-6">
          <summary className="font-semibold text-fg cursor-pointer">Histórico de pagamentos</summary>
          <div className="overflow-x-auto"><table className="w-full text-sm mt-3 text-left">
            <thead className="text-fg-muted"><tr><th className="py-2 pr-4 font-medium">Data</th><th className="pr-4 font-medium">Pedido</th><th className="pr-4 font-medium">Referente a</th><th className="pr-4 font-medium">Valor</th><th className="font-medium">Situação</th></tr></thead>
            <tbody>{contract.charges.map((charge) => (
              <tr key={charge.orderId} className="border-t border-line text-fg-soft">
                <td className="py-2 pr-4 whitespace-nowrap">{formatDay(charge.paidAt ?? charge.createdAt)}</td>
                <td className="pr-4">{charge.reference}</td>
                <td className="pr-4">{charge.kind === 'upgrade' ? `Adicional: ${charge.modules.join(', ')}` : charge.periodEnd ? `${formatDay(charge.periodStart)} a ${formatDay(charge.periodEnd)}` : charge.modules.join(', ')}</td>
                <td className="pr-4 whitespace-nowrap">{formatMoney(charge.amountCents)}<small className="block text-fg-muted">{METHOD[charge.method] ?? charge.method}</small></td>
                <td>{CHARGE_LABEL[charge.status] ?? charge.status}</td>
              </tr>))}</tbody>
          </table></div>
          <p className="text-xs text-fg-muted mt-2">Reembolso e comprovantes ficam em <Link className="underline" to="/my-orders">Meus pedidos</Link>.</p>
        </details>
      )}

      {checkout && (
        <CheckoutModal
          product={{
            code: 'bot-subscription', family: 'bot', name: checkout.kind === 'upgrade' ? 'Módulo adicional do bot' : 'Assinatura do bot', description: null,
            priceCents: checkout.totalCents, currency: 'BRL', isLifetime: false, recurringEligible: false, recurringInterval: null, recurringFrequency: null, durationDays: null,
          }}
          createOrder={async () => {
            const { order } = await plansApi.checkout(contract.id, checkout.kind, checkout.modules);
            if (!order) throw new Error('Este módulo já entrou sem cobrança. Feche esta janela.');
            return order;
          }}
          onClose={() => { setCheckout(null); void reload(); }}
        />
      )}
    </section>
  );
}
