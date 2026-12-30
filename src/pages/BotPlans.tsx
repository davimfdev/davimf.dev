import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { dashboardApi } from '../features/bot-dashboard/api';
import { plansApi, toggleModule, type Interval, type PlanCatalog, type PlanQuote } from '../features/bot-plans/api';
import { formatMoney } from '../features/checkout/api';
import { CheckoutModal } from '../features/checkout/CheckoutModal';
import { LegalAcceptance } from '../features/checkout/LegalAcceptance';

const PERIOD: Record<Interval, { label: string; per: string }> = { month: { label: 'Mensal', per: 'por mês' }, year: { label: 'Anual', per: 'por ano' } };
const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Não foi possível concluir.');

/** Configurador público. A escolha fica no endereço, então sobrevive ao login e pode ser compartilhada. */
export default function BotPlans() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [catalog, setCatalog] = useState<PlanCatalog | null>(null);
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [quote, setQuote] = useState<PlanQuote | null>(null);
  const [promoInput, setPromoInput] = useState(params.get('promo') ?? '');
  const [error, setError] = useState('');
  const [open, setOpen] = useState<'checkout' | 'trial' | null>(null);

  useEffect(() => {
    plansApi.catalog().then(setCatalog).catch((caught) => setError(messageOf(caught)));
    dashboardApi.session().then(() => setLoggedIn(true)).catch(() => setLoggedIn(false));
  }, []);

  const promo = params.get('promo') ?? '';
  const interval: Interval | undefined = catalog?.intervals.find((item) => item === params.get('plan')) ?? catalog?.intervals[0];
  const selected = useMemo(() => {
    const asked = (params.get('modules') ?? '').split(',');
    const base = (catalog?.modules ?? []).filter((module) => module.required || asked.includes(module.code));
    return [...new Set(base.flatMap((module) => [...module.requires, module.code]))];
  }, [catalog, params]);
  const key = selected.join(',');

  useEffect(() => {
    if (!interval || !key) return;
    let current = true;
    setError('');
    plansApi.quote(key.split(','), interval, promo)
      .then((result) => { if (current) setQuote(result); })
      .catch((caught) => { if (current) { setQuote(null); setError(messageOf(caught)); } });
    return () => { current = false; };
  }, [key, interval, promo]);

  const update = (changes: Record<string, string>) => setParams((current) => {
    const next = new URLSearchParams(current);
    for (const [name, value] of Object.entries(changes)) if (value) next.set(name, value); else next.delete(name);
    return next;
  }, { replace: true });

  const start = (kind: 'checkout' | 'trial') => {
    if (loggedIn) setOpen(kind);
    else window.location.href = `/api/dashboard-login?returnTo=${encodeURIComponent(`/bots?${params.toString()}`)}`;
  };

  if (!catalog || !interval) {
    return <div className="container mx-auto px-4 py-16 text-center text-fg-muted" role="status">
      {error || (catalog ? 'As assinaturas estão fechadas no momento.' : <Loader2 className="animate-spin mx-auto" aria-label="Carregando planos" />)}
    </div>;
  }

  const price = (monthly: number) => formatMoney(interval === 'year' ? monthly * catalog.annualMonthsCharged : monthly);
  const create = (email: string, trial: boolean) => plansApi.create({ email, modules: selected, interval, promo, trial });

  return (
    <div className="container mx-auto px-4 py-12 max-w-5xl">
      <h1 className="text-4xl font-display font-bold text-fg">Monte o bot do seu servidor</h1>
      <p className="text-fg-muted mt-3 max-w-2xl">Escolha os módulos. Depois do pagamento você cadastra o bot, escolhe o servidor e os módulos ligam sozinhos.</p>

      <div className="grid lg:grid-cols-[1fr_320px] gap-8 mt-10 items-start">
        <div className="flex flex-col gap-3">
          {catalog.intervals.length > 1 && (
            <fieldset className="flex gap-2 mb-2">
              <legend className="sr-only">Período da assinatura</legend>
              {catalog.intervals.map((item) => (
                <label key={item} className={`cursor-pointer rounded-full border px-5 py-2 text-sm font-medium focus-within:ring-2 focus-within:ring-accent/60 ${item === interval ? 'border-accent text-fg' : 'border-line text-fg-muted'}`}>
                  <input type="radio" name="plan" className="sr-only" checked={item === interval} onChange={() => update({ plan: item })} />
                  {PERIOD[item].label}
                  {item === 'year' && catalog.annualMonthsCharged < 12 && <span className="text-accent"> · pague {catalog.annualMonthsCharged} meses</span>}
                </label>
              ))}
            </fieldset>
          )}
          {catalog.modules.map((module) => {
            const needs = module.requires.map((code) => catalog.modules.find((other) => other.code === code)).filter((other) => other && !other.required);
            return (
              <label key={module.code} className="glass-panel p-5 flex items-start gap-4 cursor-pointer">
                <input type="checkbox" className="mt-1.5 accent-accent" checked={selected.includes(module.code)} disabled={module.required}
                  onChange={() => update({ modules: toggleModule(selected, module.code, catalog.modules).join(',') })} />
                <span className="flex-1">
                  <strong className="text-fg">{module.label}</strong>
                  <span className="block text-sm text-fg-muted mt-1">{module.description}</span>
                  {module.required && <span className="block text-xs text-accent mt-1">Faz parte de toda assinatura</span>}
                  {needs.length > 0 && <span className="block text-xs text-accent mt-1">Inclui {needs.map((other) => other?.label).join(', ')}, somado ao valor</span>}
                </span>
                <span className="text-fg font-medium whitespace-nowrap">{price(module.monthlyPriceCents)}</span>
              </label>
            );
          })}
        </div>

        <aside className="glass-panel p-6 lg:sticky lg:top-20" aria-label="Resumo da assinatura">
          <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); update({ promo: promoInput.trim().toUpperCase() }); }}>
            <input aria-label="Cupom" placeholder="Cupom" maxLength={30} value={promoInput} onChange={(event) => setPromoInput(event.target.value)}
              className="w-full min-w-0 bg-surface-2 border border-line rounded-lg px-3 py-2 text-sm text-fg" />
            <button type="submit" className="btn-secondary text-sm py-2 px-4">Aplicar</button>
          </form>
          {quote && (
            <div className="mt-5" aria-live="polite">
              {quote.discountCents > 0 && quote.promo && (
                <p className="text-sm text-fg-muted">
                  {formatMoney(quote.subtotalCents)} menos {quote.promo.percent}%
                  {quote.promo.cycles ? ` ${quote.promo.cycles === 1 ? 'na primeira cobrança' : `nas ${quote.promo.cycles} primeiras cobranças`}` : ''}
                </p>
              )}
              <p className="text-3xl font-bold text-fg">{formatMoney(quote.totalCents)}</p>
              <p className="text-sm text-fg-muted">{PERIOD[interval].per}</p>
            </div>
          )}
          {error && <p role="alert" className="text-sm text-danger mt-4">{error}</p>}
          <button type="button" className="btn-primary w-full mt-5 disabled:opacity-60" disabled={!quote || loggedIn === null} onClick={() => start('checkout')}>
            {loggedIn === false ? 'Entrar e assinar' : 'Assinar'}
          </button>
          {catalog.trialDays > 0 && (
            <button type="button" className="btn-secondary w-full mt-3" disabled={!quote || loggedIn === null} onClick={() => start('trial')}>
              Testar {catalog.trialDays} dias grátis
            </button>
          )}
          <p className="text-xs text-fg-muted mt-4">
            O preço contratado não muda enquanto a assinatura estiver ativa. Se uma renovação atrasar, o bot continua por {catalog.graceDays} dias.
          </p>
        </aside>
      </div>

      {open === 'trial' && <TrialForm days={catalog.trialDays} onClose={() => setOpen(null)} onSubmit={async (email) => { await create(email, true); navigate('/my-bots'); }} />}
      {open === 'checkout' && quote && (
        <CheckoutModal
          product={{
            code: 'bot-subscription', family: 'bot', name: 'Assinatura do bot', description: null, priceCents: quote.totalCents, currency: 'BRL',
            isLifetime: false, recurringEligible: false, recurringInterval: null, recurringFrequency: null, durationDays: null,
          }}
          createOrder={async (email) => {
            const { order } = await create(email, false);
            if (!order) throw new Error('Pedido não criado.');
            return order;
          }}
          // O pedido, pago ou não, já está na página da assinatura.
          onClose={() => navigate('/my-bots')}
        />
      )}
    </div>
  );
}

function TrialForm({ days, onClose, onSubmit }: { days: number; onClose: () => void; onSubmit: (email: string) => Promise<void> }) {
  const [email, setEmail] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setError('');
    try { await onSubmit(email.trim()); } catch (caught) { setError(messageOf(caught)); setBusy(false); }
  };
  return (
    <form onSubmit={(event) => void submit(event)} className="glass-panel p-6 mt-8 max-w-md flex flex-col gap-4" aria-label="Teste grátis">
      <h2 className="text-xl font-bold text-fg">Teste por {days} dias</h2>
      <p className="text-sm text-fg-muted">Nada é cobrado. No fim, o bot para se você não assinar.</p>
      <label className="text-sm text-fg flex flex-col gap-1.5">E-mail para os avisos
        <input autoFocus required type="email" maxLength={254} autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)}
          className="bg-surface-2 border border-line rounded-lg px-3.5 py-2.5 text-fg" />
      </label>
      <LegalAcceptance checked={accepted} onChange={setAccepted} />
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <div className="flex gap-3">
        <button type="submit" className="btn-primary disabled:opacity-60" disabled={busy || !accepted}>{busy ? 'Começando…' : 'Começar teste'}</button>
        <button type="button" className="btn-secondary" onClick={onClose}>Voltar</button>
      </div>
    </form>
  );
}
