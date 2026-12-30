import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { GitCompare, Save, Trash2 } from 'lucide-react';
import { dashboardApi, describeError, type Backup, type BackupList, type BackupRestore } from './api';
import { useDashboardContext } from './dashboardContext';
import { FieldControl } from './FieldControl';
import type { ConfigField } from './sections/fields';

type Change = {
  key: string; kind: string; op: 'create' | 'update' | 'delete'; name: string; blocked: string | null; warnings: string[];
  fields: Array<{ name: string; from: string | null; to: string | null }>;
};
type Card = 'list' | 'compare' | 'settings';
type Preview = { hash: string; deletes: number; steps: Array<Change & { because: string | null }> };

const kinds: Array<[string, string]> = [
  ['role', 'Cargos'], ['channel', 'Canais e categorias'], ['order', 'Ordem'], ['members', 'Cargos dos membros'], ['server', 'Servidor'],
  ['automod', 'AutoMod do Discord'], ['emoji', 'Emojis'], ['sticker', 'Figurinhas'], ['config', 'Configuração do bot'],
];
const kindLabel = Object.fromEntries(kinds);
const opLabel = { create: 'Recriar', update: 'Alterar', delete: 'Apagar' };
const triggers = { manual: 'Manual', scheduled: 'Automático', 'pre-restore': 'Antes de restaurar' };
const restoreStatus = { running: 'Em andamento', done: 'Concluída', partial: 'Concluída em parte', failed: 'Falhou', interrupted: 'Interrompida' };
const fieldLabels: Record<string, string> = {
  name: 'Nome', permissions: 'Permissões', color: 'Cor', hoist: 'Separado na lista', mentionable: 'Pode ser mencionado', topic: 'Tópico',
  parent_id: 'Categoria', permission_overwrites: 'Permissões do canal', nsfw: 'Adulto', rate_limit_per_user: 'Modo lento', user_limit: 'Limite de pessoas',
  bitrate: 'Qualidade de áudio', members: 'Membros que recebem o cargo de volta', enabled: 'Ligado', icon: 'Ícone', verification_level: 'Nível de verificação',
};
const configNames: Record<string, string> = { channels: 'Canais e logs', roles: 'Cargos do bot', toggles: 'Recursos ligados', settings: 'Ajustes', general: 'Geral' };

const settingFields: Array<ConfigField & { setting: string }> = [
  { key: 'interval', setting: 'backup:interval-hours', label: 'Backup automático', kind: 'select', fallback: '24', options: [
    { value: '0', label: 'Desligado' }, { value: '6', label: 'A cada 6 horas' }, { value: '12', label: 'A cada 12 horas' }, { value: '24', label: 'Todo dia' }, { value: '168', label: 'Toda semana' },
  ] },
  { key: 'keep', setting: 'backup:keep', label: 'Quantos automáticos guardar', kind: 'number', fallback: '7', required: true, min: 1, max: 30, description: 'Os mais velhos são apagados. Os manuais ficam até o dono excluir.' },
  { key: 'keepDays', setting: 'backup:keep-days', label: 'Guardar por no máximo (dias)', kind: 'number', fallback: '0', required: true, min: 0, max: 365, description: '0 = sem prazo. O mais novo nunca é apagado.' },
];

const when = (date: string) => new Date(date).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const size = (bytes: number | null) => (bytes === null ? '' : bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(1).replace('.', ',')} MB`);
const nameOf = (change: Change) => (change.kind === 'config' && configNames[change.name]) || change.name || 'Sem nome';

/** A lista vem do banco; comparar, restaurar e excluir passam pelo bot, que confere quem é o dono. */
export function BackupsSection() {
  const { guildId, runAction, reload } = useDashboardContext();
  const [list, setList] = useState<BackupList | null>(null);
  const [loadError, setLoadError] = useState('');
  /** A resposta aparece no cartão em que a pessoa mexeu. */
  const [status, setStatus] = useState<{ card: Card; text: string }>({ card: 'list', text: '' });
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<{ backup: Backup; changes: Change[] } | null>(null);

  const load = useCallback(async () => {
    try { setList(await dashboardApi.backups(guildId)); setLoadError(''); }
    catch (reason) { setLoadError(describeError(reason)); }
  }, [guildId]);
  useEffect(() => { void load(); }, [load]);
  const running = [...list?.backups ?? [], ...list?.restores ?? []].some((item) => item.status === 'running');
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => void load(), 5000);
    return () => clearInterval(timer);
  }, [running, load]);
  // A restauração pode ter mudado a configuração que as outras páginas mostram.
  const restoring = list?.restores.some((item) => item.status === 'running') ?? false;
  const wasRestoring = useRef(false);
  useEffect(() => {
    if (wasRestoring.current && !restoring) void reload();
    wasRestoring.current = restoring;
  }, [restoring, reload]);

  /** Devolve a resposta do bot, ou `null` com o motivo na tela. */
  const run = async (card: Card, kind: string, payload: Record<string, string>, waiting: string) => {
    setBusy(true); setStatus({ card, text: waiting });
    try { const answer = await runAction(kind, payload); setStatus({ card, text: '' }); return answer; }
    catch (reason) { setStatus({ card, text: describeError(reason) }); return null; }
    finally { setBusy(false); }
  };
  const change = async (card: Card, kind: string, payload: Record<string, string>, waiting: string) => {
    const answer = await run(card, kind, payload, waiting);
    if (answer === null) return false;
    setStatus({ card: card === 'compare' ? 'list' : card, text: answer }); // restaurou: a comparação fecha
    await load();
    return true;
  };
  const compare = async (backup: Backup) => {
    setOpen(null);
    const answer = await run('list', 'backup-diff', { id: backup.id }, 'Comparando com o servidor de agora…');
    if (answer) setOpen({ backup, changes: JSON.parse(answer) as Change[] });
  };

  if (!list) return <><p role="status">{loadError || 'Carregando…'}</p>{loadError && <button type="button" className="bd-button bd-button--quiet" onClick={() => void load()}>Tentar de novo</button>}</>;
  return <>
    <section className="bd-editor bd-collection" aria-label="Backups" aria-busy={busy}>
      <header><div><h2>Versões</h2><small>Guardam cargos, canais, permissões, ordem, AutoMod, emojis, figurinhas, quem tem cada cargo e a configuração do bot. Mensagens apagadas não voltam.</small></div></header>
      <div className="bd-collection-list">
        {list.backups.length === 0 && <p className="bd-collection-empty">Nenhum backup ainda. Faça o primeiro agora.</p>}
        {list.backups.map((backup) => <article key={backup.id} className="bd-collection-item" aria-label={`Versão ${backup.version}`}>
          <div className="bd-item-row">
            <div className="bd-item-heading"><strong>Versão {backup.version} · {when(backup.createdAt)}</strong>
              <small>{[triggers[backup.trigger], ...(backup.status === 'running' ? ['em andamento…'] : backup.status === 'failed' ? [`falhou: ${backup.error}`]
                : [size(backup.sizeBytes), `${backup.counts.role ?? 0} cargos`, `${backup.counts.channel ?? 0} canais`, ...(backup.counts.members ? [`${backup.counts.members} membros`] : [])])].join(' · ')}</small>
              {backup.warnings.length > 0 && <details className="bd-backup-notes"><summary>Avisos ({backup.warnings.length})</summary><Notes lines={backup.warnings} /></details>}</div>
            {backup.status === 'ready' && <div className="bd-item-actions">
              <button type="button" className="is-quiet" aria-label={`Comparar a versão ${backup.version}`} disabled={busy} onClick={() => void compare(backup)}><GitCompare /> Comparar</button>
              {list.isOwner && <button type="button" className="is-danger" aria-label={`Excluir a versão ${backup.version}`} disabled={busy} onClick={() => {
                if (window.confirm(`Excluir a versão ${backup.version}? Isso não pode ser desfeito.`)) { setOpen(null); void change('list', 'backup-delete', { id: backup.id }, 'Excluindo…'); }
              }}><Trash2 /></button>}
            </div>}
          </div>
        </article>)}
      </div>
      <div className="bd-card-actions">
        <button type="button" className="bd-button bd-button--primary" disabled={busy || running} onClick={() => void change('list', 'backup-create', {}, 'Pedindo ao bot…')}><Save /> Fazer backup agora</button>
        <span role="status">{(status.card === 'list' && status.text) || loadError}</span>
      </div>
    </section>
    {open && <Compare key={open.backup.id} backup={open.backup} changes={open.changes} isOwner={list.isOwner} busy={busy || running} status={status.card === 'compare' ? status.text : ''} run={(...args) => run('compare', ...args)}
      onRestore={async (payload) => { if (await change('compare', 'backup-restore', payload, 'Conferindo o servidor…')) setOpen(null); }} />}
    <History restores={list.restores} />
    {list.isOwner && <Settings busy={busy} status={status.card === 'settings' ? status.text : ''} onSave={async (payload) => { if (await change('settings', 'backup-settings', payload, 'Salvando…')) await reload(); }} />}
  </>;
}

function Compare({ backup, changes, isOwner, busy, status, run, onRestore }: {
  backup: Backup; changes: Change[]; isOwner: boolean; busy: boolean; status: string;
  run: (kind: string, payload: Record<string, string>, waiting: string) => Promise<string | null>; onRestore: (payload: Record<string, string>) => Promise<void>;
}) {
  const { data } = useDashboardContext();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [preview, setPreview] = useState<Preview | null>(null);
  const [confirm, setConfirm] = useState('');
  // Mudou a escolha, a prévia não vale mais.
  const pick = (keys: string[], on: boolean) => {
    setPreview(null); setConfirm('');
    setPicked((current) => { const next = new Set(current); keys.forEach((key) => (on ? next.add(key) : next.delete(key))); return next; });
  };
  const missing = changes.filter((change) => change.op !== 'delete');
  const groups = [
    ...kinds.map(([kind, label]) => ({ label, items: missing.filter((change) => change.kind === kind), extra: false })),
    { label: 'Não existiam no backup', items: changes.filter((change) => change.op === 'delete'), extra: true },
  ].filter(({ items }) => items.length > 0);
  const payload = { id: backup.id, keys: [...picked].join(',') };
  const show = async () => {
    const answer = await run('backup-preview', payload, 'Montando a prévia…');
    if (answer) setPreview(JSON.parse(answer) as Preview);
  };
  const submit = (event: FormEvent) => { event.preventDefault(); if (preview) void onRestore({ ...payload, hash: preview.hash, confirm: confirm.trim() }); };

  return <section className="bd-editor" aria-label={`Comparação com a versão ${backup.version}`}>
    <header><div><h2>Agora e na versão {backup.version}</h2><small>{changes.length === 0 ? 'O servidor está igual ao backup.' : 'Escolha o que deve voltar a ser como no backup. Nada muda antes da prévia e da confirmação.'}</small></div>
      {changes.length > 0 && <span>Diferenças: {changes.length}</span>}</header>
    {groups.map(({ label, items, extra }) => {
      const free = items.filter((item) => !item.blocked).map((item) => item.key);
      const all = free.length > 0 && free.every((key) => picked.has(key));
      return <div key={label} className="bd-backup-group" role="group" aria-label={label}>
        <div className="bd-item-row"><h3>{label} <small>({items.length})</small></h3>
          {free.length > 0 && <button type="button" className="bd-link" disabled={busy} onClick={() => pick(free, !all)}>{all ? 'Desmarcar' : 'Marcar'} todos</button>}</div>
        {extra && <p>Foram criados depois. Marcar aqui <strong>apaga</strong> o item do servidor, com as mensagens dele se for um canal.</p>}
        <ul>{items.map((item) => <li key={item.key}>
          <label><input type="checkbox" checked={picked.has(item.key)} disabled={busy || item.blocked !== null} onChange={(event) => pick([item.key], event.target.checked)} />
            <span><strong>{nameOf(item)}</strong> <em data-op={item.op}>{opLabel[item.op]}</em></span></label>
          <Details change={item} />
        </li>)}</ul>
      </div>;
    })}
    {changes.length > 0 && <div className="bd-card-actions">
      <button type="button" className="bd-button bd-button--quiet" disabled={busy || picked.size === 0} onClick={() => void show()}>Ver prévia ({picked.size})</button>
      <span role="status">{status}</span>
    </div>}
    {preview && <form className="bd-backup-preview" aria-label="Prévia da restauração" onSubmit={submit}>
      <h3>O que o bot vai fazer, nesta ordem</h3>
      <ol>{preview.steps.map((step) => <li key={step.key}><em data-op={step.op}>{opLabel[step.op]}</em> {kindLabel[step.kind]}: <strong>{nameOf(step)}</strong>
        {step.because && <small> · necessário para {configNames[step.because] ?? step.because}</small>}{step.op !== 'delete' && <Details change={step} />}</li>)}</ol>
      <p>Antes de começar, o bot salva o servidor como está agora em uma versão nova. O que for recriado ganha um ID novo no Discord e canais voltam sem as mensagens. Quem saiu do servidor não volta.</p>
      {!isOwner ? <p>Só o dono do servidor pode restaurar.</p> : <>
        {preview.deletes > 0 && <label className="bd-field" htmlFor="backup-confirm"><span>{preview.deletes} {preview.deletes === 1 ? 'item será apagado' : 'itens serão apagados'} do servidor, sem volta</span>
          <small>Para confirmar, digite o nome do servidor: {data.guild.name}</small>
          <input id="backup-confirm" required autoComplete="off" maxLength={100} value={confirm} disabled={busy} onChange={(event) => setConfirm(event.target.value)} /></label>}
        <footer><button type="submit" disabled={busy || (preview.deletes > 0 && !confirm.trim())}>Restaurar {preview.steps.length} {preview.steps.length === 1 ? 'item' : 'itens'}</button></footer>
      </>}
    </form>}
  </section>;
}

function Details({ change }: { change: Change }) {
  const text = (value: string | null) => (value === 'true' ? 'sim' : value === 'false' ? 'não' : value || 'vazio');
  if (!change.blocked && change.fields.length === 0 && change.warnings.length === 0) return null;
  return <div className="bd-backup-details">
    {change.blocked && <p>Não dá para restaurar: {change.blocked}</p>}
    {change.fields.map((field) => <p key={field.name}>{fieldLabels[field.name] ?? field.name}: {change.kind === 'members' ? field.to
      : ['permissions', 'permission_overwrites'].includes(field.name) ? <>{field.from && <>sai {field.from}</>}{field.from && field.to && '; '}{field.to && <>entra {field.to}</>}</>
        : <>{text(field.from)} → {text(field.to)}</>}</p>)}
    <Notes lines={change.warnings} />
  </div>;
}

function Notes({ lines }: { lines: string[] }) {
  return <>{lines.map((line) => <p key={line} className="is-warning">{line}</p>)}</>;
}

function History({ restores }: { restores: BackupRestore[] }) {
  if (restores.length === 0) return null;
  return <section className="bd-editor bd-collection" aria-label="Histórico de restaurações">
    <header><div><h2>Restaurações</h2><small>As 10 últimas, com o que não deu certo.</small></div></header>
    <div className="bd-collection-list">{restores.map((restore) => <article key={restore.id} className="bd-collection-item">
      <div className="bd-item-heading"><strong>Versão {restore.version} · {when(restore.createdAt)}</strong>
        <small>{restoreStatus[restore.status]} · {restore.done} de {restore.total} passos{restore.error && ` · ${restore.error}`}</small>
        {restore.steps.length > 0 && <details className="bd-backup-notes"><summary>Observações ({restore.steps.length})</summary>
          <Notes lines={restore.steps.map((step) => `${step.name}${step.status === 'ok' ? '' : step.status === 'failed' ? ' falhou' : ' foi pulado'}: ${step.detail}`)} /></details>}</div>
    </article>)}</div>
  </section>;
}

function Settings({ busy, status, onSave }: { busy: boolean; status: string; onSave: (payload: Record<string, string>) => Promise<void> }) {
  const { configMap } = useDashboardContext();
  const saved = configMap('settings');
  const [draft, setDraft] = useState<Record<string, string>>(() => Object.fromEntries(settingFields.map((field) => [field.key, String(saved[field.setting] ?? field.fallback)])));
  return <section className="bd-editor" aria-label="Agenda e retenção">
    <header><div><h2>Agenda e retenção</h2></div></header>
    <form onSubmit={(event) => { event.preventDefault(); void onSave(draft); }}>
      <div className="bd-editor-grid">{settingFields.map((field) => <FieldControl key={field.key} id={`backup-${field.key}`} field={field} value={draft[field.key]} disabled={busy}
        onChange={(value) => setDraft({ ...draft, [field.key]: String(value) })} />)}</div>
      <footer><span role="status">{status}</span><button type="submit" disabled={busy}>Salvar</button></footer>
    </form>
  </section>;
}
