import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { describeError } from '../api';
import { BotOffline } from '../BotOffline';
import { useDashboardContext } from '../dashboardContext';
import { SelectField } from '../SelectField';
import { useBotData } from '../useBotData';

type Incident = {
  id: number; type: string; label: string; userId: string | null; channelId: string | null; rule: string; evidence: string | null; reason: string | null;
  action: string; blocked: boolean; hits: number; status: string; caseNumber: number | null; appeal: string | null;
  reviewerId: string | null; note: string | null; reviewedAt: number | null; createdAt: number; updatedAt: number;
};
type Center = {
  health: Array<{ key: string; label: string; state: 'on' | 'off' | 'degraded'; detail: string }>;
  aiDownSince: number | null;
  stats: { detected: number; blocked: number; waiting: number };
  quarantined: Array<{ userId: string; incidentId: number; roles: number; createdAt: number; expiresAt: number | null }>;
  bots: Array<{ userId: string; name: string; permissions: string }>;
  incidents: Incident[]; total: number; page: number; pageSize: number; names: Record<string, string>;
};

const TYPES = [
  ['', 'Todos os tipos'], ['automod', 'AutoMod do Discord'], ['text', 'Texto impróprio'], ['image', 'Imagem imprópria'], ['link', 'Link suspeito'], ['qr', 'QR Code suspeito'],
  ['spam', 'Canal-armadilha'], ['raid', 'Invasão em massa'], ['nuke', 'Destruição em massa'], ['roles', 'Permissão perigosa em cargo'], ['bots', 'Bot com permissões demais'],
].map(([value, label]) => ({ value, label }));
const STATUS: Record<string, string> = { handled: 'Resolvido sozinho', pending: 'Esperando revisão', contested: 'Contestado', confirmed: 'Confirmado', dismissed: 'Falso positivo' };
const STATUSES = [{ value: '', label: 'Todas as situações' }, { value: 'queue', label: 'Esperando decisão' }, ...Object.entries(STATUS).map(([value, label]) => ({ value, label }))];
const PERIODS = [['7', 'Últimos 7 dias'], ['30', 'Últimos 30 dias'], ['90', 'Últimos 90 dias']].map(([value, label]) => ({ value, label }));
const HEALTH = { on: 'Funcionando', off: 'Desligada', degraded: 'Com problema' };
const ALL = { type: '', status: '', days: '30', userId: '', page: '0' };

const number = (value: number) => value.toLocaleString('pt-BR');
const date = (value: number) => new Date(value).toLocaleString('pt-BR', { dateStyle: 'medium', timeStyle: 'short' });

export function SecurityCenterSection() {
  const { data } = useDashboardContext();
  return data.info?.online ? <SecurityCenter /> : <BotOffline what="ver e revisar os incidentes de segurança" />;
}

/** Tudo vive no bot: aqui só se consulta e se decide. */
function SecurityCenter() {
  const { runAction, channels } = useDashboardContext();
  const [filter, setFilter] = useState(ALL);
  const [person, setPerson] = useState('');
  const { data, error, loading, refresh } = useBotData<Center>('security', filter);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ card: '', text: '' });
  const [open, setOpen] = useState<number | null>(null);

  const change = (next: Partial<typeof ALL>) => setFilter((current) => ({ ...current, page: '0', ...next }));
  const run = async (card: string, kind: string, payload: Record<string, string>) => {
    setBusy(true); setMessage({ card, text: 'Pedindo ao bot…' });
    try { setMessage({ card, text: await runAction(kind, payload) }); setOpen(null); refresh(); }
    catch (reason) { setMessage({ card, text: describeError(reason) }); }
    finally { setBusy(false); }
  };
  const said = (card: string) => (message.card === card ? message.text : '');
  const retry = <p role="status">{error || (loading ? 'Consultando o bot…' : '')}{error && <> <button type="button" className="bd-link" onClick={refresh}>Tentar de novo</button></>}</p>;
  if (!data) return retry;

  const name = (id: string) => data.names[id] ?? `Pessoa fora do servidor (${id})`;
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const badId = person !== '' && !/^\d{15,20}$/.test(person);

  return <>
    <article className="bd-guild-card" aria-label="Resumo"><dl>
      <div><dt>Detectados em 30 dias</dt><dd>{number(data.stats.detected)}</dd></div>
      <div><dt>Bloqueados em 30 dias</dt><dd>{number(data.stats.blocked)}</dd></div>
      <div><dt>Esperando decisão</dt><dd>{number(data.stats.waiting)}{data.stats.waiting > 0
        && <small><button type="button" className="bd-link" onClick={() => { setPerson(''); setFilter({ ...ALL, status: 'queue', days: '90' }); }}>Ver a fila</button></small>}</dd></div>
      <div><dt>Em quarentena agora</dt><dd>{number(data.quarantined.length)}</dd></div>
    </dl></article>

    <section className="bd-editor" aria-labelledby="security-health">
      <header><div><h2 id="security-health">Proteções</h2><small>Ligada não basta: aqui aparece também o que falta para cada uma funcionar.</small></div>
        <button type="button" className="bd-button bd-button--quiet" disabled={loading} onClick={refresh}><RefreshCw /> Atualizar</button></header>
      <div className="bd-editor-body">
        {data.aiDownSince !== null && <p className="bd-guidance" role="alert">A IA está fora do ar desde {date(data.aiDownSince)}. Textos e imagens estão passando sem essa verificação; as outras proteções continuam valendo.</p>}
        <ul className="bd-case-list bd-health-list">{data.health.map((item) => <li key={item.key}>
          <strong>{item.label}</strong><span className={`bd-status${item.state === 'on' ? ' is-good' : ''}${item.state === 'off' ? ' is-off' : ''}`}><span aria-hidden="true" />{HEALTH[item.state]}</span>
          {item.detail && <small>{item.detail}</small>}</li>)}</ul>
      </div>
    </section>

    {data.quarantined.length > 0 && <section className="bd-editor bd-collection" aria-labelledby="security-quarantine" aria-busy={busy}>
      <header><div><h2 id="security-quarantine">Em quarentena</h2><small>Liberar devolve os cargos guardados e tira o castigo.</small></div></header>
      <div className="bd-collection-list">{data.quarantined.map((item) => <article key={item.userId} className="bd-collection-item" aria-label={name(item.userId)}>
        <div className="bd-item-row">
          <div className="bd-item-heading"><strong>{name(item.userId)}</strong><small>Desde {date(item.createdAt)}, {item.expiresAt ? `até ${date(item.expiresAt)}` : 'até alguém liberar'} · {item.roles} cargo(s) guardado(s) · incidente {item.incidentId}</small></div>
          <div className="bd-item-actions"><button type="button" className="is-quiet" disabled={busy} onClick={() => {
            if (window.confirm(`Liberar ${name(item.userId)} e devolver os cargos?`)) void run('quarantine', 'security-release', { userId: item.userId });
          }}>Liberar</button></div>
        </div>
      </article>)}</div>
    </section>}
    {said('quarantine') && <p role="status">{said('quarantine')}</p>}

    {data.bots.length > 0 && <section className="bd-editor" aria-labelledby="security-bots">
      <header><div><h2 id="security-bots">Bots com muito poder</h2><small>Se não reconhece algum, tire as permissões dele no Discord.</small></div></header>
      <div className="bd-editor-body"><ul className="bd-case-list">{data.bots.map((bot) => <li key={bot.userId}><strong>{bot.name}</strong><small>{bot.permissions}</small></li>)}</ul></div>
    </section>}

    <section className="bd-editor bd-collection" aria-labelledby="security-incidents" aria-busy={loading || busy}>
      <header><div><h2 id="security-incidents">Incidentes</h2><small>Ficam guardados por 90 dias, sem a mensagem nem a imagem original.</small></div><span>{number(data.total)}</span></header>
      <div className="bd-editor-body">
        <div className="bd-security-filters">
          <SelectField id="security-status" label="Situação" value={filter.status} options={STATUSES} onChange={(status) => change({ status })} />
          <SelectField id="security-type" label="Tipo" value={filter.type} options={TYPES} onChange={(type) => change({ type })} />
          <SelectField id="security-days" label="Período" value={filter.days} options={PERIODS} onChange={(days) => change({ days })} />
          <form className="bd-field" onSubmit={(event) => { event.preventDefault(); if (!badId) change({ userId: person }); }}>
            <input type="search" inputMode="numeric" aria-label="ID da pessoa" aria-invalid={badId} placeholder="ID da pessoa e Enter" value={person}
              onChange={(event) => { const next = event.target.value.trim(); setPerson(next); if (!next) change({ userId: '' }); }} />
          </form>
        </div>
        {retry}
        {said('incidents') && <p role="status">{said('incidents')}</p>}
      </div>
      <div className="bd-collection-list">
        {!data.incidents.length && !loading && <p className="bd-collection-empty">Nenhum incidente com esses filtros.</p>}
        {data.incidents.map((item) => {
          const channel = channels.find(({ id }) => id === item.channelId);
          return <article key={item.id} className="bd-collection-item" aria-label={`Incidente ${item.id}`}>
            <div className="bd-item-row">
              <div className="bd-item-heading"><strong>{item.label}{item.hits > 1 && ` · ${item.hits} vezes`}</strong>
                <small>{[item.userId && name(item.userId), channel && `#${channel.name}`, date(item.updatedAt), `nº ${item.id}`].filter(Boolean).join(' · ')}</small></div>
              <div className="bd-item-actions"><span className={`bd-status${['handled', 'confirmed'].includes(item.status) ? ' is-good' : ''}${item.status === 'dismissed' ? ' is-off' : ''}`}><span aria-hidden="true" />{STATUS[item.status] ?? item.status}</span>
                {item.status !== 'dismissed' && <button type="button" className="is-quiet" aria-expanded={open === item.id} disabled={busy}
                  onClick={() => { setMessage({ card: '', text: '' }); setOpen(open === item.id ? null : item.id); }}>Revisar</button>}</div>
            </div>
            <dl className="bd-security-facts">
              <div><dt>Regra</dt><dd>{item.rule}</dd></div>
              {item.evidence && <div><dt>Evidência</dt><dd>{item.evidence}</dd></div>}
              {item.reason && <div><dt>Por quê</dt><dd><WithNames text={item.reason} name={name} /></dd></div>}
              <div><dt>O que foi feito</dt><dd>{item.action}</dd></div>
              {item.appeal && <div><dt>Contestação</dt><dd>{item.appeal}</dd></div>}
              {item.reviewerId && <div><dt>Revisão</dt><dd>{name(item.reviewerId)}{item.reviewedAt && `, ${date(item.reviewedAt)}`}{item.note && `: ${item.note}`}</dd></div>}
            </dl>
            {open === item.id && <Review item={item} busy={busy} status={said(`review-${item.id}`)}
              onDecide={(decision, note) => run(decision === 'contest' ? 'incidents' : `review-${item.id}`, 'security-review', { id: String(item.id), decision, note })} />}
            {open !== item.id && said(`review-${item.id}`) && <p role="status">{said(`review-${item.id}`)}</p>}
          </article>;
        })}
      </div>
      {pages > 1 && <div className="bd-card-actions">
        <button type="button" className="bd-button bd-button--quiet" disabled={loading || data.page === 0} onClick={() => change({ page: String(data.page - 1) })}>Anterior</button>
        <span>Página {data.page + 1} de {pages}</span>
        <button type="button" className="bd-button bd-button--quiet" disabled={loading || data.page + 1 >= pages} onClick={() => change({ page: String(data.page + 1) })}>Próxima</button>
      </div>}
    </section>
  </>;
}

/** O bot escreve pessoas como no Discord: `<@id>`. */
function WithNames({ text, name }: { text: string; name: (id: string) => string }) {
  return <>{text.replace(/<@(\d+)>/g, (_match, id: string) => name(id))}</>;
}

function Review({ item, busy, status, onDecide }: { item: Incident; busy: boolean; status: string; onDecide: (decision: string, note: string) => void }) {
  const [note, setNote] = useState('');
  const id = `security-note-${item.id}`;
  return <div className="bd-security-review">
    <div className="bd-field"><label htmlFor={id}>Observação</label>
      <textarea id={id} rows={2} maxLength={500} value={note} disabled={busy} onChange={(event) => setNote(event.target.value)} />
      <small>Opcional. Se a pessoa contestou, ela recebe este texto.</small></div>
    <div className="bd-item-actions">
      <button type="button" disabled={busy} onClick={() => onDecide('confirm', note)}>Confirmar</button>
      <button type="button" className="is-quiet" disabled={busy} onClick={() => {
        if (window.confirm('Encerrar como falso positivo? Avisos, quarentena e permissões ligados a este incidente são desfeitos.')) onDecide('dismiss', note);
      }}>Falso positivo</button>
      {item.userId && <button type="button" className="is-danger" disabled={busy} onClick={() => {
        if (window.confirm('Confirmar e pôr em quarentena? Os cargos são guardados e podem ser devolvidos.')) onDecide('quarantine', note);
      }}>Pôr em quarentena</button>}
      {!item.appeal && item.userId && <button type="button" className="is-quiet" disabled={busy || !note.trim()} title="Escreva na observação o que a pessoa disse"
        onClick={() => onDecide('contest', note)}>Registrar contestação</button>}
    </div>
    <span role="status">{status}</span>
  </div>;
}
