import { AlertTriangle, Bot, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  CHARGE_LABEL, formatDay, plansAdminApi, STATUS_LABEL, toCents,
  type AdminContract, type AdminModule, type Charge, type ContractEvent, type ContractStatus, type LegacyGuild, type Overview, type PlanSettings, type Promotion,
} from '../features/bot-plans/api';
import { ApiError, formatMoney } from '../features/checkout/api';
import '../features/bot-dashboard/dashboard.css';
import '../features/bot-dashboard/editors.css';

type Run = (action: () => Promise<unknown>, done: string) => Promise<boolean>;
type Section = { overview: Overview; busy: boolean; run: Run };

const reais = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');

export default function BotBilling() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [status, setStatus] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    try { setOverview(await plansAdminApi.overview()); setStatus(null); }
    catch (error) { setStatus(error instanceof ApiError ? error.status : 0); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const run: Run = async (action, done) => {
    setBusy(true); setMessage('');
    try { await action(); await load(); setMessage(done); return true; }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Falha na solicitação.'); return false; }
    finally { setBusy(false); }
  };

  return (
    <div className="bd-picker-page">
      <header className="bd-picker-brand"><span><Bot /> BaseBot</span><Link to="/dashboard">Voltar aos servidores</Link></header>
      <main className="bd-picker-content">
        <div className="bd-picker-heading"><p>Suporte global</p><h1>Assinaturas</h1><span>Clientes, cobranças, preços e liberações.</span></div>
        {!overview && status === null && <div className="bd-skeleton-list" aria-label="Carregando assinaturas">{[0, 1, 2].map((item) => <span key={item} />)}</div>}
        {!overview && status === 401 && <div className="bd-empty"><Bot /><h2>Entre para ver as assinaturas</h2><p>Use a conta do Discord com permissão global.</p><a className="bd-button bd-button--primary" href="/api/dashboard-login?returnTo=/dashboard/billing">Entrar com Discord</a></div>}
        {!overview && status === 403 && <div className="bd-empty"><AlertTriangle /><h2>Acesso restrito</h2><p>Só o suporte global vê esta página.</p></div>}
        {!overview && status !== null && status !== 401 && status !== 403 && <div className="bd-empty"><AlertTriangle /><h2>Não foi possível carregar as assinaturas</h2><p>Nada foi alterado.</p><button className="bd-button bd-button--quiet" type="button" onClick={() => void load()}><RefreshCw /> Tentar novamente</button></div>}
        {overview && <>
          <section className="bd-guild-card" aria-label="Resumo"><dl>
            <div><dt>Receita recorrente por mês</dt><dd>{formatMoney(overview.totals.mrrCents)}</dd></div>
            <div><dt>Recebido em 30 dias</dt><dd>{formatMoney(overview.totals.receivedCents)}</dd></div>
            <div><dt>Clientes com acesso</dt><dd>{overview.totals.clients}</dd></div>
            <div><dt>Em atraso</dt><dd>{formatMoney(overview.totals.overdueCents)}<small>{overview.totals.byStatus.PAST_DUE} vencida(s), {overview.totals.byStatus.SUSPENDED} suspensa(s)</small></dd></div>
          </dl></section>
          <p role="status" className="bd-billing-message">{message}</p>
          <Contracts overview={overview} busy={busy} run={run} />
          <Legacy overview={overview} busy={busy} run={run} />
          <Catalog overview={overview} busy={busy} run={run} />
          <Rules key={JSON.stringify(overview.settings)} overview={overview} busy={busy} run={run} />
          <Promotions overview={overview} busy={busy} run={run} />
        </>}
      </main>
    </div>
  );
}

function Contracts({ overview, busy, run }: Section) {
  const [filter, setFilter] = useState<ContractStatus | ''>('');
  const [open, setOpen] = useState('');
  const shown = overview.contracts.filter((contract) => (filter ? contract.status === filter : contract.status !== 'CANCELLED'));
  return (
    <section className="bd-editor" aria-labelledby="contracts">
      <header><div><h2 id="contracts">Assinaturas</h2></div>
        <label className="bd-field"><span>Situação</span><select value={filter} onChange={(event) => setFilter(event.target.value as ContractStatus | '')}>
          <option value="">Todas em aberto</option>
          {(Object.keys(STATUS_LABEL) as ContractStatus[]).map((status) => <option key={status} value={status}>{STATUS_LABEL[status]} ({overview.totals.byStatus[status]})</option>)}
        </select></label>
      </header>
      <div className="bd-editor-body">
        {shown.length === 0 && <p>Nenhuma assinatura aqui.</p>}
        {shown.map((contract) => (
          <article className="bd-billing-row" key={contract.id}>
            <div className="bd-guild-row">
              <div className="bd-guild-main">
                <div className="bd-guild-title"><h3>{contract.guildName ?? 'Sem servidor'}</h3>
                  <span className={`bd-status ${contract.status === 'ACTIVE' && !contract.attention ? 'is-good' : 'is-warning'}`}><span aria-hidden="true" />{contract.attention ? 'Conferir cobrança' : STATUS_LABEL[contract.status]}</span></div>
                <p>{contract.userEmail} · {contract.cancelAtPeriodEnd ? 'encerra' : contract.status === 'ACTIVE' && contract.mrrCents === 0 ? 'renova sozinha em' : 'vence'} {formatDay(contract.periodEnd)} · {formatMoney(contract.mrrCents)}/mês</p>
              </div>
              <button type="button" className="bd-button bd-button--quiet" aria-expanded={open === contract.id} onClick={() => setOpen(open === contract.id ? '' : contract.id)}>{open === contract.id ? 'Fechar' : 'Detalhes'}</button>
            </div>
            {open === contract.id && <ContractDetails contract={contract} catalog={overview.catalog} legacy={overview.legacy} busy={busy} run={run} />}
          </article>
        ))}
      </div>
    </section>
  );
}

function ContractDetails({ contract, catalog, legacy, busy, run }: { contract: AdminContract; catalog: AdminModule[]; legacy: LegacyGuild[]; busy: boolean; run: Run }) {
  const [reason, setReason] = useState('');
  const [server, setServer] = useState('');
  const [history, setHistory] = useState<{ events: ContractEvent[]; charges: Charge[] } | null>(null);
  const label = (code: string) => catalog.find((module) => module.code === code)?.label ?? code;
  const { id } = contract;
  useEffect(() => { plansAdminApi.history(id).then(setHistory).catch(() => setHistory({ events: [], charges: [] })); }, [id, contract]);
  const blocked = busy || reason.trim().length < 3;
  const act = (action: () => Promise<unknown>, done: string, question?: string) => {
    if (question && !window.confirm(question)) return;
    void run(action, done).then((ok) => { if (ok) setReason(''); });
  };
  const loose = catalog.filter((module) => !contract.granted.includes(module.code) && !contract.modules.some((item) => item.module === module.code && !item.removeAt));
  return (
    <div className="bd-billing-details">
      <p>Cliente {contract.userId} · bot {contract.botUserId ?? 'não cadastrado'} · {contract.interval === 'year' ? 'anual' : 'mensal'}{contract.promoCode ? ` · cupom ${contract.promoCode}` : ''}</p>
      <p>{contract.modules.map((item) => `${label(item.module)} ${formatMoney(item.priceCents)}${item.removeAt ? ` (sai em ${formatDay(item.removeAt)})` : ''}`).join(' · ')}</p>
      {contract.granted.length > 0 && <p>Liberados pelo suporte: {contract.granted.map(label).join(', ')}</p>}
      <label className="bd-field"><span>Motivo</span><small>Obrigatório para as ações abaixo. Fica no histórico.</small>
        <input maxLength={300} value={reason} disabled={busy} onChange={(event) => setReason(event.target.value)} /></label>
      {!contract.guildId && ['TRIAL', 'ACTIVE', 'PAST_DUE'].includes(contract.status) && legacy.length > 0 && <>
        <label className="bd-field"><span>Servidor desta assinatura</span><small>Os módulos do servidor passam a seguir esta assinatura.</small>
          <select value={server} disabled={busy} onChange={(event) => setServer(event.target.value)}>
            <option value="">Escolha um servidor</option>
            {legacy.map((guild) => <option key={guild.guildId} value={guild.guildId}>{guild.guildName} · {guild.clientName}</option>)}
          </select></label>
        <div className="bd-billing-actions"><button type="button" className="bd-button bd-button--primary" disabled={blocked || !server} onClick={() => act(() => plansAdminApi.link(id, server, reason), 'Servidor vinculado.')}>Usar neste servidor</button></div>
      </>}
      <div className="bd-billing-actions">
        {contract.status !== 'CANCELLED' && loose.map((module) => <button key={module.code} type="button" className="bd-button bd-button--quiet" disabled={blocked} onClick={() => act(() => plansAdminApi.grant(id, module.code, reason), `${module.label} liberado.`)}>Liberar {module.label}</button>)}
        {contract.granted.map((code) => <button key={code} type="button" className="bd-button bd-button--quiet" disabled={blocked} onClick={() => act(() => plansAdminApi.grant(id, code, reason, true), `Liberação de ${label(code)} encerrada.`)}>Encerrar liberação de {label(code)}</button>)}
        {contract.guildId && <button type="button" className="bd-button bd-button--quiet" disabled={blocked} onClick={() => act(() => plansAdminApi.unlink(id, reason), 'Servidor desvinculado.', 'Desvincular? O servidor volta ao controle manual com os módulos de agora, e a assinatura fica livre para outro servidor.')}>Desvincular bot e servidor</button>}
        {contract.status !== 'CANCELLED' && !contract.cancelAtPeriodEnd && <button type="button" className="bd-button bd-button--quiet" disabled={blocked} onClick={() => act(() => plansAdminApi.cancel(id, reason, false), 'Cancelamento agendado.', 'Cancelar no fim do período pago?')}>Cancelar no vencimento</button>}
        {contract.status !== 'CANCELLED' && <button type="button" className="bd-button bd-button--quiet" disabled={blocked} onClick={() => act(() => plansAdminApi.cancel(id, reason, true), 'Assinatura encerrada.', 'Encerrar agora? O bot para de atender este servidor na hora. Nada é reembolsado.')}>Encerrar agora</button>}
      </div>
      {history && <>
        <h4>Pagamentos</h4>
        {history.charges.length === 0 && <p>Nenhum pagamento.</p>}
        <ul>{history.charges.map((charge) => <li key={charge.orderId}>{formatDay(charge.paidAt ?? charge.createdAt)} · {charge.reference} · {formatMoney(charge.amountCents)} · {CHARGE_LABEL[charge.status] ?? charge.status}{charge.auto ? ' · automática' : ''}</li>)}</ul>
        <h4>Histórico</h4>
        <ul>{history.events.map((event, index) => <li key={index}>{formatDay(event.createdAt)} · {event.actor === 'system' ? 'sistema' : event.actor} · {EVENT[event.kind] ?? event.kind}{event.reason ? ` · ${event.reason}` : ''}</li>)}</ul>
      </>}
    </div>
  );
}

const EVENT: Record<string, string> = {
  created: 'criada', 'trial-started': 'teste iniciado', 'period-paid': 'período pago', 'upgrade-paid': 'adicional pago', 'upgrade-paid-twice': 'adicional pago em dobro: reembolsar',
  'modules-added': 'módulos adicionados', 'modules-removed': 'módulos removidos', 'modules-kept': 'remoção desfeita', 'modules-expired': 'módulos saíram',
  'cancel-scheduled': 'cancelamento agendado', 'cancel-undone': 'cancelamento desfeito', cancelled: 'encerrada', 'past-due': 'venceu', suspended: 'suspensa',
  refund: 'reembolso', chargeback: 'contestação', 'auto-renew-on': 'renovação automática ligada', 'auto-renew-off': 'renovação automática desligada',
  'auto-charge-declined': 'cobrança automática recusada', 'auto-charge-mismatch': 'cobrança automática com valor menor: conferir no provedor',
  'bot-added': 'bot cadastrado', 'bot-token-replaced': 'token trocado', 'server-linked': 'servidor vinculado', 'server-unlinked': 'servidor desvinculado',
  'module-granted': 'módulo liberado', 'grant-revoked': 'liberação encerrada', adopted: 'vinculada pelo suporte', 'free-renewed': 'renovada sem cobrança',
};

function Legacy({ overview, busy, run }: Section) {
  const [open, setOpen] = useState('');
  return (
    <section className="bd-editor" aria-labelledby="legacy">
      <header><div><h2 id="legacy">Servidores sem assinatura ({overview.legacy.length})</h2><small>Clientes anteriores. Nada muda para eles até você vincular, e vincular não cobra nada antes do vencimento que você escolher. Cada servidor tem a sua assinatura, e um cliente pode ter várias.</small></div></header>
      <div className="bd-editor-body">
        {overview.legacy.length === 0 && <p>Nenhum servidor sem assinatura.</p>}
        {overview.legacy.map((guild) => (
          <article className="bd-billing-row" key={guild.guildId}>
            <div className="bd-guild-row">
              <div className="bd-guild-main"><div className="bd-guild-title"><h3>{guild.guildName}</h3></div><p>{guild.clientName}{guild.hosted ? '' : ' · fora do host: sem pagamento, só os módulos param'}</p></div>
              <button type="button" className="bd-button bd-button--quiet" aria-expanded={open === guild.guildId} aria-label={`Vincular ${guild.guildName}`} onClick={() => setOpen(open === guild.guildId ? '' : guild.guildId)}>{open === guild.guildId ? 'Fechar' : 'Vincular'}</button>
            </div>
            {open === guild.guildId && <Adopt guild={guild} overview={overview} busy={busy} run={run} />}
          </article>
        ))}
      </div>
    </section>
  );
}

function Adopt({ guild, overview, busy, run }: Section & { guild: LegacyGuild }) {
  const clients = [...new Map(overview.contracts.map((contract) => [`${contract.userId} ${contract.userEmail}`, contract])).entries()];
  const on = overview.catalog.filter((module) => !guild.disabledModules.includes(module.code));
  const [form, setForm] = useState({ userId: guild.ownerId ?? '', email: '', interval: 'month' as 'month' | 'year', due: '', reason: '' });
  const catalogPrices = (interval: 'month' | 'year') => Object.fromEntries(on.map((module) =>
    [module.code, reais(module.monthlyPriceCents * (interval === 'year' ? overview.settings.annualMonthsCharged : 1))]));
  const [prices, setPrices] = useState<Record<string, string>>(() => catalogPrices('month'));
  const cents = Object.entries(prices).map(([code, value]) => [code, toCents(value)] as const);
  const invalid = cents.some(([, value]) => value === null);
  const field = (key: 'userId' | 'email' | 'due' | 'reason', label: string, type = 'text') => (
    <label className="bd-field"><span>{label}</span><input required type={type} value={form[key]} disabled={busy} onChange={(event) => setForm({ ...form, [key]: event.target.value })} /></label>);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(() => plansAdminApi.adopt({
      guildId: guild.guildId, userId: form.userId.trim(), email: form.email.trim(), interval: form.interval, reason: form.reason,
      // Fim do dia em Brasília.
      dueAt: `${form.due}T23:59:59-03:00`, prices: Object.fromEntries(cents) as Record<string, number>,
    }), `${guild.guildName} vinculado.`);
  };
  return (
    <form className="bd-billing-details" onSubmit={submit}>
      <div className="bd-editor-grid">
        {clients.length > 0 && <label className="bd-field"><span>Cliente já cadastrado</span><select value={clients.some(([key]) => key === `${form.userId} ${form.email}`) ? `${form.userId} ${form.email}` : ''} disabled={busy} onChange={(event) => {
          const client = clients.find(([key]) => key === event.target.value)?.[1];
          if (client) setForm({ ...form, userId: client.userId, email: client.userEmail });
        }}><option value="">Outro cliente</option>
          {clients.map(([key, client]) => <option key={key} value={key}>{client.userEmail} · {client.userId}</option>)}</select></label>}
        {field('userId', 'Discord do cliente (id)')}{field('email', 'E-mail do cliente', 'email')}
        <label className="bd-field"><span>Período</span><select value={form.interval} disabled={busy} onChange={(event) => {
          const interval = event.target.value as 'month' | 'year';
          setForm({ ...form, interval }); setPrices(catalogPrices(interval));
        }}><option value="month">Mensal</option><option value="year">Anual</option></select></label>
        {field('due', 'Próximo vencimento', 'date')}
        {on.map((module) => <label key={module.code} className="bd-field"><span>{module.label} por {form.interval === 'year' ? 'ano' : 'mês'} (R$)</span>
          <input required inputMode="decimal" value={prices[module.code]} aria-invalid={toCents(prices[module.code]) === null} disabled={busy} onChange={(event) => setPrices({ ...prices, [module.code]: event.target.value })} /></label>)}
        {field('reason', 'Motivo')}
      </div>
      <p>Com todos os preços em R$ 0,00, a assinatura renova sozinha.</p>
      <footer><button type="submit" className="bd-button bd-button--primary" disabled={busy || invalid}>Vincular sem cobrar</button></footer>
    </form>
  );
}

function Catalog({ overview, busy, run }: Section) {
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <section className="bd-editor" aria-labelledby="catalog">
      <header><div><h2 id="catalog">Módulos e preços</h2><small>Um preço novo vale para assinaturas novas. Quem já assina mantém o preço contratado.</small></div></header>
      <div className="bd-editor-body">
        {overview.catalog.map((module) => (
          <article className="bd-billing-row" key={module.code}>
            <div className="bd-guild-row">
              <div className="bd-guild-main"><div className="bd-guild-title"><h3>{module.label}</h3>{!module.active && <span className="bd-status is-warning"><span aria-hidden="true" />Fora de venda</span>}</div>
                <p>{formatMoney(module.monthlyPriceCents)} por mês{module.requires.length > 0 ? ` · exige ${module.requires.join(', ')}` : ''}</p></div>
              <button type="button" className="bd-button bd-button--quiet" aria-label={`Editar ${module.label}`} onClick={() => setEditing(editing === module.code ? null : module.code)}>{editing === module.code ? 'Fechar' : 'Editar'}</button>
            </div>
            {editing === module.code && <ModuleForm module={module} overview={overview} busy={busy} run={run} onSaved={() => setEditing(null)} />}
          </article>
        ))}
        {editing === '' ? <ModuleForm overview={overview} busy={busy} run={run} onSaved={() => setEditing(null)} />
          : <button type="button" className="bd-button bd-button--quiet" onClick={() => setEditing('')}>Novo módulo</button>}
      </div>
    </section>
  );
}

function ModuleForm({ module, overview, busy, run, onSaved }: Section & { module?: AdminModule; onSaved: () => void }) {
  const [form, setForm] = useState({
    code: module?.code ?? '', label: module?.label ?? '', description: module?.description ?? '', price: module ? reais(module.monthlyPriceCents) : '',
    requires: module?.requires ?? [], active: module?.active ?? false, sort: String(module?.sort ?? 100),
  });
  const cents = toCents(form.price);
  const text = (key: 'code' | 'label' | 'description' | 'price' | 'sort', label: string, hint?: string) => (
    <label className="bd-field"><span>{label}</span>{hint && <small>{hint}</small>}<input required={key !== 'description'} type={key === 'sort' ? 'number' : 'text'} value={form[key]} disabled={busy || (key === 'code' && Boolean(module))} onChange={(event) => setForm({ ...form, [key]: event.target.value })} /></label>);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (cents === null) return;
    void run(() => plansAdminApi.saveModule({ code: form.code.trim(), label: form.label.trim(), description: form.description.trim(), monthlyPriceCents: cents, requires: form.requires, active: form.active, sort: Number(form.sort) }), 'Módulo salvo.')
      .then((ok) => { if (ok) onSaved(); });
  };
  return (
    <form className="bd-billing-details" onSubmit={submit}>
      <div className="bd-editor-grid">
        {text('code', 'Código', 'O nome do módulo dentro do bot. Não muda depois.')}{text('label', 'Nome')}{text('description', 'Descrição')}{text('price', 'Preço por mês (R$)')}{text('sort', 'Ordem')}
        <label className="bd-toggle"><span><strong>À venda</strong><small>Só ligue quando o bot já tiver o módulo.</small></span><input type="checkbox" checked={form.active} disabled={busy || module?.required} onChange={(event) => setForm({ ...form, active: event.target.checked })} /></label>
        {overview.catalog.filter((other) => !other.required && other.code !== module?.code).map((other) => (
          <label key={other.code} className="bd-toggle"><span><strong>Exige {other.label}</strong></span><input type="checkbox" checked={form.requires.includes(other.code)} disabled={busy}
            onChange={(event) => setForm({ ...form, requires: event.target.checked ? [...form.requires, other.code] : form.requires.filter((code) => code !== other.code) })} /></label>))}
      </div>
      <footer><button type="submit" className="bd-button bd-button--primary" disabled={busy || cents === null}>Salvar módulo</button></footer>
    </form>
  );
}

const RULES: Array<{ key: 'annualMonthsCharged' | 'trialDays' | 'graceDays' | 'reminderDays'; label: string; hint: string; min: number; max: number }> = [
  { key: 'annualMonthsCharged', label: 'Meses cobrados no anual', hint: '10 = dois meses grátis.', min: 1, max: 12 },
  { key: 'trialDays', label: 'Dias de teste grátis', hint: '0 desliga o teste.', min: 0, max: 90 },
  { key: 'graceDays', label: 'Dias de tolerância', hint: 'Depois do vencimento, antes de suspender.', min: 0, max: 60 },
  { key: 'reminderDays', label: 'Aviso antes do vencimento (dias)', hint: 'Um e-mail por período.', min: 1, max: 30 },
];

function Rules({ overview, busy, run }: Section) {
  const [form, setForm] = useState<PlanSettings>(overview.settings);
  return (
    <section className="bd-editor" aria-labelledby="rules">
      <header><div><h2 id="rules">Regras de cobrança</h2></div></header>
      <form className="bd-editor-body" onSubmit={(event) => { event.preventDefault(); void run(() => plansAdminApi.saveSettings(form), 'Regras salvas.'); }}>
        <div className="bd-editor-grid">
          <label className="bd-toggle"><span><strong>Vender plano mensal</strong></span><input type="checkbox" checked={form.monthlyEnabled} disabled={busy} onChange={(event) => setForm({ ...form, monthlyEnabled: event.target.checked })} /></label>
          <label className="bd-toggle"><span><strong>Vender plano anual</strong></span><input type="checkbox" checked={form.annualEnabled} disabled={busy} onChange={(event) => setForm({ ...form, annualEnabled: event.target.checked })} /></label>
          {RULES.map((rule) => <label key={rule.key} className="bd-field"><span>{rule.label}</span><small>{rule.hint}</small><input required type="number" min={rule.min} max={rule.max} value={form[rule.key]} disabled={busy} onChange={(event) => setForm({ ...form, [rule.key]: Number(event.target.value) })} /></label>)}
        </div>
        <footer><button type="submit" className="bd-button bd-button--primary" disabled={busy}>Salvar regras</button></footer>
      </form>
    </section>
  );
}

function Promotions({ overview, busy, run }: Section) {
  const [form, setForm] = useState({ code: '', percent: '', cycles: '', maxUses: '', expires: '' });
  const save = (promotion: Omit<Promotion, 'uses'>, done: string) => run(() => plansAdminApi.savePromotion(promotion), done);
  const field = (key: keyof typeof form, label: string, type: string, hint?: string) => (
    <label className="bd-field"><span>{label}</span>{hint && <small>{hint}</small>}<input required={key === 'code' || key === 'percent'} type={type} min={type === 'number' ? 1 : undefined} max={key === 'percent' ? 90 : undefined} value={form[key]} disabled={busy} onChange={(event) => setForm({ ...form, [key]: event.target.value })} /></label>);
  return (
    <section className="bd-editor" aria-labelledby="promotions">
      <header><div><h2 id="promotions">Cupons</h2><small>Desligar um cupom não tira o desconto de quem já usou.</small></div></header>
      <div className="bd-editor-body">
        {overview.promotions.map((promotion) => (
          <div className="bd-guild-row" key={promotion.code}>
            <div className="bd-guild-main"><div className="bd-guild-title"><h3>{promotion.code}</h3></div>
              <p>{promotion.percent}% {promotion.cycles ? `em ${promotion.cycles} cobrança(s)` : 'enquanto durar a assinatura'} · {promotion.uses}{promotion.maxUses ? ` de ${promotion.maxUses}` : ''} uso(s){promotion.expiresAt ? ` · até ${formatDay(promotion.expiresAt)}` : ''}</p></div>
            <button type="button" className="bd-button bd-button--quiet" disabled={busy} aria-label={`${promotion.active ? 'Desligar' : 'Ligar'} ${promotion.code}`}
              onClick={() => void save({ ...promotion, active: !promotion.active }, promotion.active ? 'Cupom desligado.' : 'Cupom ligado.')}>{promotion.active ? 'Desligar' : 'Ligar'}</button>
          </div>
        ))}
        <form onSubmit={(event) => {
          event.preventDefault();
          void save({
            code: form.code, percent: Number(form.percent), cycles: form.cycles ? Number(form.cycles) : null, maxUses: form.maxUses ? Number(form.maxUses) : null,
            expiresAt: form.expires ? `${form.expires}T23:59:59-03:00` : null, active: true,
          }, 'Cupom salvo.').then((ok) => { if (ok) setForm({ code: '', percent: '', cycles: '', maxUses: '', expires: '' }); });
        }}>
          <div className="bd-editor-grid">{field('code', 'Código', 'text')}{field('percent', 'Desconto (%)', 'number')}{field('cycles', 'Cobranças com desconto', 'number', 'Vazio = todas.')}{field('maxUses', 'Limite de usos', 'number', 'Vazio = sem limite.')}{field('expires', 'Válido até', 'date', 'Vazio = sem prazo.')}</div>
          <footer><button type="submit" className="bd-button bd-button--primary" disabled={busy}>Salvar cupom</button></footer>
        </form>
      </div>
    </section>
  );
}
