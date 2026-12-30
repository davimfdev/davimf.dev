import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ArrowLeft, Download, Folder, Hash, Plus, Trash2, Upload, Volume2 } from 'lucide-react';
import { describeError } from './api';
import { useDashboardContext } from './dashboardContext';
import { FieldControl } from './FieldControl';
import { SelectField, type SelectOption } from './SelectField';
import { configFields, type MapField } from './sections/fields';
import { accessText, newKey, without, type Entry, type Library, type Preview, type Report, type ServerTemplate, type Step, type TemplateRole } from './serverTemplate';

const MAX_FILE = 60_000; // o mesmo teto do bot
const fields = new Map((Object.values(configFields).flat() as MapField[]).map((field) => [field.key, field]));
const panelNames: Record<string, string> = {
  'ticket-panel': 'Painel de atendimento', 'hierarchy-panel': 'Painel da hierarquia', 'finance-panel': 'Painel do financeiro',
  'actions-panel': 'Painel de ações', 'recruit-panel': 'Painel de recrutamento',
};
/** Na ordem das outras páginas: o que liga um recurso vem antes dos detalhes dele. */
const keysInOrder = (map: Record<string, unknown>) => [...fields.keys()].filter((key) => key in map).concat(Object.keys(map).filter((key) => !fields.has(key)));
const labelOf = (key: string) => fields.get(key)?.label ?? panelNames[key] ?? key;
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const channelsIn = (t: ServerTemplate) => t.categories.reduce((total, category) => total + category.channels.length, 0);

function download(template: ServerTemplate) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(template, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `modelo-${template.name.normalize('NFD').replace(/[^\w ]/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'servidor'}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

/** Modelos de servidor. O bot guarda, confere, planeja e aplica; aqui a pessoa escolhe, ajusta e acompanha. */
export function TemplatesSection() {
  const { runAction } = useDashboardContext();
  const [library, setLibrary] = useState<Library | null>(null);
  const [open, setOpen] = useState<Entry | null>(null);
  const [busy, setBusy] = useState(true);
  const [status, setStatus] = useState('');

  const run = useCallback(async (kind: string, payload: Record<string, string> = {}, done = '') => {
    setBusy(true); setStatus('Consultando o bot…');
    try { setLibrary(JSON.parse(await runAction(kind, payload)) as Library); setStatus(done); return true; }
    catch (reason) { setStatus(describeError(reason)); return false; }
    finally { setBusy(false); }
  }, [runAction]);
  useEffect(() => { void run('templates'); }, [run]);

  const importFile = async (file?: File) => {
    if (!file) return;
    if (file.size > MAX_FILE) { setStatus('O arquivo é grande demais para ser um modelo.'); return; }
    await run('template-save', { template: await file.text() }, 'Modelo importado. Nada foi aplicado: abra o modelo para conferir.');
  };

  if (!library) return <><p role="status">{status}</p>{!busy && <button type="button" className="bd-button bd-button--quiet" onClick={() => void run('templates')}>Tentar de novo</button>}</>;
  if (open) return <TemplateEditor entry={open} full={library.templates.filter(({ own }) => own).length >= library.limit}
    onBack={() => { setOpen(null); void run('templates'); }}
    onSave={async (payload) => { if (await run('template-save', payload, 'Modelo salvo.')) setOpen(null); else throw new Error(); }} saveError={status} />;

  const own = library.templates.filter((entry) => entry.own);
  const card = (entry: Entry) => {
    const { id, template } = entry;
    return <article key={id} className="bd-collection-item bd-template-card" aria-label={template.name}>
      <div className="bd-item-heading"><strong>{template.name}</strong><small>{template.description}</small></div>
      <small>{count(channelsIn(template), 'canal', 'canais')} · {count(template.roles.length, 'cargo', 'cargos')}{template.logs && ' · canais de registro'}</small>
      <div className="bd-item-actions">
        <button type="button" disabled={busy} onClick={() => { setStatus(''); setOpen(entry); }}>Ver e personalizar</button>
        <button type="button" className="is-quiet" aria-label={`Exportar ${template.name}`} title="Exportar" onClick={() => download(template)}><Download /></button>
        {entry.own && <button type="button" className="is-danger" aria-label={`Excluir ${template.name}`} disabled={busy} onClick={() => {
          if (window.confirm(`Excluir o modelo "${template.name}"? O que ele criou no servidor continua lá.`)) void run('template-delete', { id }, 'Modelo excluído.');
        }}><Trash2 /></button>}
      </div>
    </article>;
  };

  return <>
    {library.run && <LastRun run={library.run} busy={busy} onRefresh={() => void run('templates')} />}
    <section className="bd-editor" aria-label="Modelos prontos">
      <header><div><h2>Modelos prontos</h2><small>Escolha o mais parecido com o seu servidor. Você vê e ajusta tudo antes, e nada do que já existe é apagado.</small></div></header>
      <div className="bd-template-grid">{library.templates.filter((entry) => !entry.own).map(card)}</div>
    </section>
    <section className="bd-editor" aria-label="Seus modelos" aria-busy={busy}>
      <header><div><h2>Seus modelos</h2><small>Salve um modelo personalizado ou importe um arquivo exportado de outro servidor.</small></div><span>{own.length} de {library.limit}</span></header>
      {own.length > 0 && <div className="bd-template-grid">{own.map(card)}</div>}
      <div className="bd-card-actions">
        <label className="bd-button bd-button--quiet bd-file"><Upload /> Importar arquivo
          <input type="file" accept="application/json,.json" disabled={busy || own.length >= library.limit} onChange={(event) => { void importFile(event.target.files?.[0]); event.target.value = ''; }} /></label>
        <span role="status">{status}</span>
      </div>
    </section>
  </>;
}

function LastRun({ run, busy, onRefresh }: { run: NonNullable<Library['run']>; busy: boolean; onRefresh: () => void }) {
  const failed = run.report.failed ?? 0;
  return <section className="bd-editor" aria-label="Última aplicação">
    <header><div><h2>{run.status === 'running' ? 'Aplicando' : 'Última aplicação'}: {run.name}</h2><small>{new Date(run.startedAt).toLocaleString('pt-BR')}</small></div></header>
    <div className="bd-editor-body">
      {run.status === 'interrupted' && <p>O bot reiniciou no meio. Abra o mesmo modelo e aplique de novo: ele continua de onde parou, sem repetir o que já criou.</p>}
      {run.status === 'finished' && failed === 0 && <p>Tudo pronto.</p>}
      {run.status === 'finished' && failed > 0 && <p>{count(failed, 'item não foi feito', 'itens não foram feitos')}. Abra o mesmo modelo e aplique de novo para completar só o que faltou.</p>}
      {run.report.items && (run.status === 'running' || failed > 0) && <Progress report={run.report as Report} />}
      {run.status === 'running' && <button type="button" className="bd-button bd-button--quiet" disabled={busy} onClick={onRefresh}>Atualizar</button>}
    </div>
  </section>;
}

function Progress({ report }: { report: Report }) {
  const missed = report.items.filter((item) => item.status === 'FAILED' || (item.status === 'SKIPPED' && item.action !== 'SKIP'));
  return <div className="bd-template-progress">
    <progress max={report.total} value={report.done} aria-label="Andamento" />
    <span>{report.done} de {report.total}</span>
    {missed.length > 0 && <ul>{missed.map((item) => <li key={item.id}><strong>{labelOf(item.name)}</strong>: {item.message}</li>)}</ul>}
  </div>;
}

const badges = { CREATE: 'Novo', REUSE: 'Já existe', REPLACE: 'Troca', KEEP: 'Já está pronto', SKIP: 'Fica de fora' };
const Badge = ({ step }: { step?: Step }) => (step ? <span className="bd-template-badge" data-action={step.action} title={step.action === 'SKIP' ? step.detail : undefined}>{badges[step.action]}</span> : null);

function TemplateEditor({ entry, full, saveError, onBack, onSave }: {
  entry: Entry; full: boolean; saveError: string; onBack: () => void; onSave: (payload: Record<string, string>) => Promise<void>;
}) {
  const { runAction, reload, channels, roles } = useDashboardContext();
  const id = useId();
  const [draft, setDraft] = useState(entry.template);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [overwrite, setOverwrite] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [checking, setChecking] = useState(true);
  const [again, setAgain] = useState(0);
  /** A prévia cujos avisos a pessoa confirmou: se ela mudar, confirma de novo. */
  const [confirmed, setConfirmed] = useState('');
  const [phase, setPhase] = useState<'edit' | 'applying' | 'done'>('edit');
  const [report, setReport] = useState<Report | null>(null);
  const [status, setStatus] = useState('');
  const first = useRef(true);

  // A prévia acompanha as mudanças; a espera evita um pedido ao bot por letra digitada.
  useEffect(() => {
    let live = true;
    setChecking(true);
    const timer = setTimeout(async () => {
      try {
        const next = JSON.parse(await runAction('template-preview', { id: entry.id, template: JSON.stringify(draft), choices: JSON.stringify(choices), overwrite: overwrite ? '1' : '0' })) as Preview;
        if (live) { setPreview(next); setStatus(''); setChecking(false); }
      } catch (reason) {
        if (live) { setPreview(null); setStatus(describeError(reason)); setChecking(false); }
      }
    }, first.current ? 0 : 800);
    first.current = false;
    return () => { live = false; clearTimeout(timer); };
  }, [runAction, entry.id, draft, choices, overwrite, again]);

  const locked = phase !== 'edit';
  const step = (stepId: string) => preview?.steps.find((item) => item.id === stepId);
  const remove = (stepId: string) => {
    const next = without(draft, stepId);
    const left = new Set([...next.roles.map(({ key }) => `role:${key}`), ...next.categories.flatMap(({ key, channels: inside }) => [`category:${key}`, ...inside.map((channel) => `channel:${channel.key}`)])]);
    setDraft(next);
    setChoices(Object.fromEntries(Object.entries(choices).filter(([key]) => left.has(key))));
  };
  const editRole = (key: string, patch: Partial<TemplateRole>) => setDraft({ ...draft, roles: draft.roles.map((role) => (role.key === key ? { ...role, ...patch } : role)) });
  const editCategory = (key: string, patch: Partial<ServerTemplate['categories'][number]>) => setDraft({ ...draft, categories: draft.categories.map((category) => (category.key === key ? { ...category, ...patch } : category)) });

  const options: Record<string, SelectOption[]> = {
    role: roles.map((role) => ({ value: role.id, label: role.name, role })),
    category: channels.filter(({ type }) => type === 'CATEGORY').map((item) => ({ value: item.id, label: item.name })),
    text: channels.filter(({ type }) => type === 'TEXT').map((item) => ({ value: item.id, label: `#${item.name}` })),
    voice: channels.filter(({ type }) => type === 'VOICE').map((item) => ({ value: item.id, label: item.name })),
  };
  /** A linha de um cargo, categoria ou canal: nome, o que vai acontecer e a troca por um que já existe. */
  const row = (stepId: string, what: string, name: string, kind: string, onName: (name: string) => void, icon: React.ReactNode, notes: string[]) => {
    const current = step(stepId);
    const found = current?.action === 'REUSE';
    return <div className="bd-template-row" data-skip={current?.action === 'SKIP' || undefined}>
      {icon}
      <input type="text" aria-label={`Nome: ${what} ${name}`} maxLength={100} value={name} disabled={locked} onChange={(event) => onName(event.target.value)} />
      <Badge step={current} />
      <SelectField id={`${id}-${stepId}`} label={`Usar em ${name}`} value={choices[stepId] ?? ''} disabled={locked || current?.action === 'SKIP'}
        options={[{ value: '', label: current?.action === 'SKIP' ? 'Não vai ser usado' : choices[stepId] ? 'Automático' : found ? `Usar ${current.target}` : 'Criar um novo' }, ...(choices[stepId] || found ? [{ value: 'new', label: 'Criar um novo' }] : []), ...options[kind]]}
        onChange={(value) => setChoices(value ? { ...choices, [stepId]: value } : Object.fromEntries(Object.entries(choices).filter(([key]) => key !== stepId)))} />
      <button type="button" className="bd-icon-button" aria-label={`Tirar ${name} do modelo`} disabled={locked} onClick={() => remove(stepId)}><Trash2 /></button>
      {(current?.action === 'SKIP' ? [current.detail ?? ''] : notes).filter(Boolean).map((note) => <small key={note}>{note}</small>)}
    </div>;
  };
  const extra = (stepId: string, title: string, text: string) => <div className="bd-template-row" key={stepId}>
    <span className="bd-item-heading"><strong>{title}</strong><small>{step(stepId)?.action === 'SKIP' ? step(stepId)?.detail : text}</small></span>
    <Badge step={step(stepId)} />
    <button type="button" className="bd-icon-button" aria-label={`Tirar ${title} do modelo`} disabled={locked} onClick={() => remove(stepId)}><Trash2 /></button>
  </div>;
  const slotNotes = (slots: string[]) => (slots.length ? [`Função no bot: ${slots.map(labelOf).join(', ')}.`] : []);
  const roleName = (key: string) => draft.roles.find((role) => role.key === key)?.name ?? key;
  const channelName = (key?: string) => draft.categories.flatMap((category) => category.channels).find((channel) => channel.key === key)?.name;
  /** O que acontece com uma configuração, junto da descrição dela. */
  const configField = (kind: 'toggle' | 'setting', key: string): MapField => {
    const field = fields.get(key) ?? { key, label: key, kind: kind === 'toggle' ? 'boolean' : 'text', column: 'settings' } as MapField;
    const current = step(`${kind}:${key}`);
    const note = current?.action === 'SKIP' ? current.detail : current?.action === 'REPLACE' ? 'Troca o valor que está no servidor.'
      : current?.action === 'KEEP' && current.target !== current.detail ? 'O servidor já tem outro valor, que continua valendo.' : '';
    const off = kind === 'toggle' && entry.template.toggles[key] === false;
    return { ...field, label: off ? `Desligar: ${field.label}` : field.label, description: [field.description, note].filter(Boolean).join(' ') || undefined };
  };

  const creating = (kind: string) => preview?.steps.filter((item) => item.action === 'CREATE' && item.id.startsWith(`${kind}:`)).length ?? 0;
  const logs = Number(step('logs:all')?.detail ?? 0);
  const mustConfirm = preview?.warnings.some((warning) => warning.confirm) ?? false;
  const ready = preview && !checking && preview.problems.length === 0 && (!mustConfirm || confirmed === preview.seen);

  const apply = async () => {
    if (!preview) return;
    setPhase('applying'); setReport(null); setStatus('Aplicando. Pode levar alguns minutos; se fechar a página, o bot continua.');
    try {
      const result = JSON.parse(await runAction('template-apply', {
        id: entry.id, template: JSON.stringify(draft), choices: JSON.stringify(choices), overwrite: overwrite ? '1' : '0', seen: preview.seen, confirm: mustConfirm ? '1' : '0',
      }, (progress) => setReport(JSON.parse(progress) as Report))) as Report;
      setReport(result); setPhase('done');
      setStatus(result.failed ? `Quase: ${count(result.failed, 'item não foi feito', 'itens não foram feitos')}. Aplicar de novo completa só o que faltou.` : 'Pronto! O servidor está montado.');
      await reload().catch(() => undefined);
    } catch (reason) { setPhase('edit'); setStatus(describeError(reason)); setAgain((n) => n + 1); }
  };
  const save = async (asNew: boolean) => {
    try { await onSave({ ...(asNew ? {} : { id: entry.id }), template: JSON.stringify(draft) }); } catch { setStatus('save'); }
  };

  return <>
    <button type="button" className="bd-button bd-button--quiet" disabled={phase === 'applying'} onClick={onBack}><ArrowLeft /> Todos os modelos</button>
    <section className="bd-editor" aria-label="Resumo">
      <header><div><h2>{draft.name || 'Modelo sem nome'}</h2><small>{draft.description}</small></div></header>
      <div className="bd-editor-body bd-template-summary">
        <p role="status">{checking ? 'Conferindo com o servidor…' : preview ? `Vai criar ${count(creating('channel') + logs, 'canal', 'canais')}, ${count(creating('category'), 'categoria', 'categorias')} e ${count(creating('role'), 'cargo', 'cargos')}. Nada é apagado.` : 'Não deu para montar a prévia.'}</p>
        <label className="bd-toggle" htmlFor={`${id}-overwrite`}><span><strong>Trocar configurações que já existem</strong><small>Desligado, o que você já configurou no bot continua valendo e o modelo só preenche o que falta.</small></span>
          <input id={`${id}-overwrite`} type="checkbox" checked={overwrite} disabled={locked} onChange={(event) => setOverwrite(event.target.checked)} /></label>
      </div>
    </section>

    <section className="bd-editor" aria-label="Cargos"><header><div><h2>Cargos</h2><small>Nenhum cargo recebe permissão de administrar o servidor. Se precisar, dê no Discord depois.</small></div><span>{draft.roles.length}</span></header>
      <div className="bd-template-rows">{draft.roles.map((role) => <div key={role.key}>{row(`role:${role.key}`, 'cargo', role.name, 'role', (name) => editRole(role.key, { name }),
        <i className="bd-template-dot" style={role.color ? { background: role.color } : undefined} aria-hidden />, slotNotes(role.slots))}</div>)}
        <button type="button" className="bd-button bd-button--quiet" disabled={locked} onClick={() => setDraft({ ...draft, roles: [...draft.roles, { key: newKey(draft), name: 'Novo cargo', hoist: false, permissions: [], slots: [] }] })}><Plus /> Adicionar cargo</button></div>
    </section>

    <section className="bd-editor" aria-label="Canais"><header><div><h2>Canais</h2><small>Na ordem em que aparecem no Discord. Em cada um, você pode usar um canal que já tem.</small></div><span>{channelsIn(draft)}</span></header>
      <div className="bd-template-rows">
        {draft.categories.map((category) => <div className="bd-template-category" key={category.key} role="group" aria-label={category.name}>
          {row(`category:${category.key}`, 'categoria', category.name, 'category', (name) => editCategory(category.key, { name }), <Folder aria-hidden />, [accessText(draft, category)])}
          {category.channels.map((channel) => <div key={channel.key}>{row(`channel:${channel.key}`, 'canal', channel.name, channel.type,
            (name) => editCategory(category.key, { channels: category.channels.map((item) => (item.key === channel.key ? { ...item, name } : item)) }),
            channel.type === 'voice' ? <Volume2 aria-hidden /> : <Hash aria-hidden />,
            [accessText(draft, channel), ...slotNotes(channel.slots)])}</div>)}
          <button type="button" className="bd-link" disabled={locked} onClick={() => editCategory(category.key, { channels: [...category.channels, { key: newKey(draft), name: 'novo-canal', type: 'text', slots: [] }] })}>Adicionar canal de texto em {category.name}</button>
        </div>)}
        <button type="button" className="bd-button bd-button--quiet" disabled={locked} onClick={() => setDraft({ ...draft, categories: [...draft.categories, { key: newKey(draft), name: 'Nova categoria', readOnly: false, write: [], channels: [] }] })}><Plus /> Adicionar categoria</button>
      </div>
    </section>

    <section className="bd-editor" aria-label="Recursos do bot"><header><div><h2>Recursos do bot</h2><small>Só valem as partes do bot que o seu servidor tem.</small></div></header>
      <div className="bd-template-rows">
        <label className="bd-toggle" htmlFor={`${id}-logs`}><span><strong>Canais de registro</strong><small>{draft.logs && logs > 0 ? `Cria ${count(logs, 'canal', 'canais')} só para a administração, com tudo que acontece no servidor.` : 'Canais só para a administração, com tudo que acontece no servidor.'}</small></span>
          <input id={`${id}-logs`} type="checkbox" checked={draft.logs} disabled={locked} onChange={(event) => setDraft({ ...draft, logs: event.target.checked })} /></label>
        {draft.tickets.map((ticket) => extra(`ticket:${ticket.name}`, `Atendimento: ${ticket.name}`, `${ticket.description ?? ''} Quem atende: ${ticket.staff.map(roleName).join(', ')}.`.trim()))}
        {draft.selfRoles.map((panel) => extra(`selfroles:${panel.title}`, `Autocargos: ${panel.title}`, `${panel.roles.map(roleName).join(', ')}${channelName(panel.channel) ? `, em ${channelName(panel.channel)}` : ''}.`))}
        {draft.levelRewards.map((reward) => extra(`level:${reward.level}`, `Nível ${reward.level}`, `Quem chega aqui ganha o cargo ${roleName(reward.role)}.`))}
        {draft.panels.map((panel) => extra(`panel:${panel.kind}`, labelOf(panel.kind), `Publicado em ${channelName(panel.channel)}.`))}
      </div>
    </section>

    {(Object.keys(entry.template.toggles).length > 0 || Object.keys(entry.template.settings).length > 0) && <section className="bd-editor" aria-label="Configurações">
      <header><div><h2>Configurações</h2><small>Desligue ou deixe em branco o que o modelo não deve mexer.</small></div></header>
      <div className="bd-editor-body bd-editor-grid">
        {keysInOrder(entry.template.toggles).map((key) => <FieldControl key={key} id={`${id}-${key}`} field={configField('toggle', key)} value={key in draft.toggles} disabled={locked}
          onChange={(on) => setDraft({ ...draft, toggles: on ? { ...draft.toggles, [key]: entry.template.toggles[key] } : Object.fromEntries(Object.entries(draft.toggles).filter(([item]) => item !== key)) })} />)}
        {keysInOrder(entry.template.settings).map((key) => <FieldControl key={key} id={`${id}-${key}`} field={configField('setting', key)} value={draft.settings[key] ?? ''} disabled={locked}
          onChange={(value) => setDraft({ ...draft, settings: String(value ?? '') ? { ...draft.settings, [key]: String(value) } : Object.fromEntries(Object.entries(draft.settings).filter(([item]) => item !== key)) })} />)}
      </div>
    </section>}

    <section className="bd-editor" aria-label="Aplicar" aria-busy={phase === 'applying'}>
      <header><div><h2>Aplicar no servidor</h2><small>Cria o que está marcado como Novo. Se algo falhar, o resto continua e você pode aplicar de novo sem duplicar.</small></div></header>
      <div className="bd-editor-body">
        {preview && phase === 'edit' && preview.problems.length > 0 && <ul className="bd-template-problems" role="alert">{preview.problems.map((text) => <li key={text}>{text}</li>)}</ul>}
        {preview && phase === 'edit' && preview.warnings.length > 0 && <ul className="bd-template-warnings">{preview.warnings.map(({ text }) => <li key={text}>{text}</li>)}</ul>}
        {preview && phase === 'edit' && mustConfirm && <label className="bd-toggle" htmlFor={`${id}-confirm`}><span><strong>Li os avisos e quero continuar</strong><small>Eles mudam o que pessoas que já estão no servidor podem fazer.</small></span>
          <input id={`${id}-confirm`} type="checkbox" checked={confirmed === preview.seen} disabled={checking} onChange={(event) => setConfirmed(event.target.checked ? preview.seen : '')} /></label>}
        {report && <Progress report={report} />}
        <p role="status">{status === 'save' ? saveError : status}</p>
        <div className="bd-inline">
          {phase === 'done' ? <button type="button" className="bd-button bd-button--primary" onClick={() => { setPhase('edit'); setReport(null); setStatus(''); setAgain((n) => n + 1); }}>{report?.failed ? 'Conferir e tentar de novo' : 'Conferir de novo'}</button>
            : <button type="button" className="bd-button bd-button--primary" disabled={!ready || locked} onClick={() => void apply()}>{phase === 'applying' ? 'Aplicando…' : 'Aplicar no servidor'}</button>}
        </div>
      </div>
    </section>

    <section className="bd-editor" aria-label="Guardar este modelo"><header><div><h2>Guardar este modelo</h2><small>Para usar de novo ou levar a outro servidor. Guardar não aplica nada.</small></div></header>
      <div className="bd-editor-body">
        <div className="bd-editor-grid">
          <label className="bd-field" htmlFor={`${id}-name`}><span>Nome do modelo</span><input id={`${id}-name`} type="text" maxLength={80} value={draft.name} disabled={locked} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
          <label className="bd-field" htmlFor={`${id}-description`}><span>Descrição</span><input id={`${id}-description`} type="text" maxLength={300} value={draft.description ?? ''} disabled={locked} onChange={(event) => setDraft({ ...draft, description: event.target.value })} /></label>
        </div>
        <div className="bd-card-actions">
          {entry.own && <button type="button" className="bd-button bd-button--quiet" disabled={phase === 'applying'} onClick={() => void save(false)}>Salvar mudanças</button>}
          <button type="button" className="bd-button bd-button--quiet" disabled={phase === 'applying' || full} onClick={() => void save(true)}>{full ? 'Limite de modelos atingido' : 'Salvar como modelo meu'}</button>
          <button type="button" className="bd-button bd-button--quiet" onClick={() => download(draft)}><Download /> Exportar</button>
        </div>
      </div>
    </section>
  </>;
}
