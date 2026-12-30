import { useCallback, useEffect, useState } from 'react';
import { Copy, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { describeError } from './api';
import { AutomationForm, StepList, type AutomationCatalog, type Definition, type StepResult } from './AutomationForm';
import { useDashboardContext } from './dashboardContext';
import { SelectField } from './SelectField';

type Run = { id: number; name: string; trigger: string; userId: string; test: boolean; status: string; note: string | null; at: number; steps: StepResult[] };
type Automation = { id: string; name: string; state: 'off' | 'test' | 'on'; definition: Definition; nextRunAt: number | null; lastRun: Run | null };
type Answer = { limit: number; automations: Automation[]; catalog: AutomationCatalog };

const STATES = [{ value: 'off', label: 'Desligada' }, { value: 'test', label: 'Em teste' }, { value: 'on', label: 'Ligada' }];
const DONE: Record<string, string> = {
  off: 'Automação desligada. O que estava esperando foi cancelado.',
  test: 'Em teste: os eventos reais aparecem no histórico, mas nada é feito.', on: 'Automação ligada.',
};
const RUN_STATUS: Record<string, string> = {
  running: 'Executando', waiting: 'Esperando', done: 'Concluída', failed: 'Com erro', cancelled: 'Cancelada', blocked: 'Bloqueada',
};
const when = (at: number) => new Date(at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });

/** O módulo Automações. As regras vivem no bot, que confere tudo que sai daqui e devolve a lista como ficou. */
export function AutomationsSection() {
  const { runAction } = useDashboardContext();
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [busy, setBusy] = useState(true);
  /** O id da automação em edição, ou `new`. */
  const [open, setOpen] = useState<string | null>(null);
  const [status, setStatus] = useState({ card: '', text: '' });

  const run = useCallback(async (card: string, kind: string, payload: Record<string, string>, done = '') => {
    setBusy(true); setStatus({ card, text: 'Consultando o bot…' });
    try {
      setAnswer(JSON.parse(await runAction(kind, payload)) as Answer); setStatus({ card, text: done });
      if (kind === 'automation-save' || kind === 'automation-delete') setOpen(null);
    } catch (reason) { setStatus({ card, text: describeError(reason) }); }
    finally { setBusy(false); }
  }, [runAction]);
  useEffect(() => { void run('', 'automations', {}); }, [run]);

  const statusOf = (card: string) => (status.card === card ? status.text : '');
  const toggle = (card: string | null) => { setStatus({ card: '', text: '' }); setOpen(card); };
  if (!answer) return <><p role="status">{status.text}</p>{!busy && <button type="button" className="bd-button bd-button--quiet" onClick={() => void run('', 'automations', {})}>Tentar de novo</button>}</>;
  const { automations, limit, catalog } = answer;
  const save = (card: string, name: string, definition: Definition, id?: string) =>
    void run(card, 'automation-save', { ...(id ? { id } : {}), name, definition: JSON.stringify(definition) }, id ? 'Automação salva.' : 'Automação criada, ainda desligada. Teste e depois ligue.');
  const full = automations.length >= limit;

  return <>
    <section className="bd-editor bd-collection" aria-label="Automações" aria-busy={busy}>
      <header><div><h2>Automações</h2></div><span>{automations.length} de {limit}</span></header>
      <div className="bd-collection-list">
        {automations.length === 0 && open !== 'new' && <p className="bd-collection-empty">Nenhuma automação ainda. Crie uma para o bot agir sozinho quando algo acontecer.</p>}
        {automations.map((item) => {
          const trigger = catalog.triggers.find(({ key }) => key === item.definition.trigger);
          const details = [trigger?.label, trigger?.off, item.state !== 'off' && item.nextRunAt && `próxima em ${when(item.nextRunAt)}`,
            item.lastRun && `última: ${RUN_STATUS[item.lastRun.status]}, ${when(item.lastRun.at)}`].filter(Boolean).join(' · ');
          return <article key={item.id} className="bd-collection-item" aria-label={item.name}>
            <div className="bd-item-row">
              <div className="bd-item-heading"><strong>{item.name}</strong><small>{details}</small></div>
              <div className="bd-item-actions">
                <button type="button" className="is-quiet" aria-expanded={open === item.id} disabled={busy} onClick={() => toggle(open === item.id ? null : item.id)}><Pencil /> Editar</button>
                <button type="button" className="is-quiet" aria-label={`Duplicar ${item.name}`} disabled={busy || full} onClick={() => void run('', 'automation-duplicate', { id: item.id }, 'Cópia criada, desligada.')}><Copy /></button>
                <button type="button" className="is-danger" aria-label={`Excluir ${item.name}`} disabled={busy} onClick={() => {
                  if (window.confirm(`Excluir "${item.name}"? O que estiver esperando é cancelado. Isso não pode ser desfeito.`)) void run('', 'automation-delete', { id: item.id }, 'Automação excluída.');
                }}><Trash2 /></button>
              </div>
            </div>
            <div className="bd-inline bd-item-row--next">
              <SelectField id={`state-${item.id}`} label={`Situação de ${item.name}`} value={item.state} options={STATES} disabled={busy}
                onChange={(state) => { if (state !== item.state) void run(item.id, 'automation-state', { id: item.id, state }, DONE[state]); }} />
              {open !== item.id && <span role="status">{statusOf(item.id)}</span>}
            </div>
            {open === item.id && <AutomationForm initial={item} catalog={catalog} busy={busy} status={statusOf(item.id)} onCancel={() => toggle(null)} onSubmit={(name, definition) => save(item.id, name, definition, item.id)} />}
          </article>;
        })}
        {open === 'new' && <article className="bd-collection-item" aria-label="Nova automação">
          <AutomationForm catalog={catalog} busy={busy} status={statusOf('')} onCancel={() => toggle(null)} onSubmit={(name, definition) => save('', name, definition)} /></article>}
      </div>
      <div className="bd-card-actions">
        <button type="button" className="bd-button bd-button--quiet" disabled={busy || full} onClick={() => toggle('new')}><Plus /> {full ? `Limite de ${limit} atingido` : 'Nova automação'}</button>
        {open !== 'new' && <span role="status">{statusOf('')}</span>}
      </div>
    </section>
    <History automations={automations} />
  </>;
}

function History({ automations }: { automations: Automation[] }) {
  const { runAction } = useDashboardContext();
  const [only, setOnly] = useState('');
  const [runs, setRuns] = useState<Run[]>([]);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(true);
  const [status, setStatus] = useState('');

  const load = useCallback(async (id: string, before?: number) => {
    setBusy(true); setStatus('Consultando o bot…');
    try {
      const page = (JSON.parse(await runAction('automation-runs', { ...(id ? { id } : {}), ...(before ? { before: String(before) } : {}) })) as { runs: Run[] }).runs;
      setRuns((old) => (before ? [...old, ...page] : page)); setMore(page.length === 20); setStatus('');
    } catch (reason) { setStatus(describeError(reason)); }
    finally { setBusy(false); }
  }, [runAction]);
  useEffect(() => { void load(''); }, [load]);

  return <section className="bd-editor bd-collection" aria-label="Histórico" aria-busy={busy}>
    <header><div><h2>Histórico</h2></div><span>Últimos 30 dias</span></header>
    <div className="bd-card-actions">
      <SelectField id="automation-history" label="Automação no histórico" value={only} options={[{ value: '', label: 'Todas as automações' }, ...automations.map(({ id, name }) => ({ value: id, label: name }))]} disabled={busy}
        onChange={(id) => { setOnly(id); void load(id); }} />
      <button type="button" className="bd-button bd-button--quiet" disabled={busy} onClick={() => void load(only)}><RefreshCw /> Atualizar</button>
      <span role="status">{status}</span>
    </div>
    <div className="bd-collection-list">
      {!busy && runs.length === 0 && !status && <p className="bd-collection-empty">Nada rodou ainda.</p>}
      {runs.map((item) => <article key={item.id} className="bd-collection-item" aria-label={`${item.name}, ${when(item.at)}`}>
        <div className="bd-item-heading"><strong>{item.name}</strong>
          <small>{[item.test && 'Teste', RUN_STATUS[item.status], when(item.at), item.trigger, item.userId && `pessoa ${item.userId}`].filter(Boolean).join(' · ')}</small>
          {item.note && <small>{item.note}</small>}</div>
        {item.steps.length > 0 && <StepList steps={item.steps} />}
      </article>)}
    </div>
    {more && <div className="bd-card-actions"><button type="button" className="bd-button bd-button--quiet" disabled={busy} onClick={() => void load(only, runs[runs.length - 1].id)}>Mostrar mais</button></div>}
  </section>;
}
