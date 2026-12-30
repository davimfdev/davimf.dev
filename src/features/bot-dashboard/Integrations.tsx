import { Fragment, useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import { Copy, Trash2 } from 'lucide-react';
import { dashboardApi, describeError, type Integration, type IntegrationHistory, type IntegrationKey, type IntegrationsState, type IntegrationWebhook } from './api';
import { useDashboardContext } from './dashboardContext';
import { ValuePicker } from './pickers';
import { SelectField } from './SelectField';

type Draft = Pick<Integration, 'name' | 'enabled' | 'scopes' | 'allowedRoleIds' | 'allowedChannelIds' | 'ratePerMinute' | 'dailyQuota'> & { id?: string };
type Change = (action: string, input: Record<string, unknown>, done: string) => Promise<boolean>;

const NEW: Draft = { name: '', enabled: true, scopes: [], allowedRoleIds: [], allowedChannelIds: [], ratePerMinute: 60, dailyQuota: 5000 };
const FIELDS = [{ key: 'name', label: 'Nome' }, { key: 'url', label: 'Endereço' }, { key: 'events', label: 'Eventos' }, { key: 'ratePerMinute', label: 'Pedidos por minuto' }, { key: 'dailyQuota', label: 'Pedidos por dia' }];
const EXPIRY = [{ value: '', label: 'Não vence' }, { value: '30', label: '30 dias' }, { value: '90', label: '90 dias' }, { value: '365', label: '1 ano' }];
const KEY_STATUS = { active: 'ativa', expired: 'vencida', revoked: 'revogada' };
const DELIVERY_STATUS = { pending: 'na fila', delivered: 'entregue', failed: 'desistiu' };
const DELIVERY_ERRORS: Record<string, string> = {
  http_error: 'o destino recusou', timeout: 'demorou demais', tls_error: 'certificado inválido', connection_error: 'não conectou',
  blocked_address: 'endereço não público', signing_error: 'falta a chave de cifra no bot', expired: 'passou de 3 dias',
};
const when = (value: string | null) => (value ? new Date(value).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '');
const toggled = (list: string[], item: string, on: boolean) => (on ? [...list, item] : list.filter((other) => other !== item));

/** Quem liga sistemas de fora ao servidor: o que cada um pode fazer, as chaves dele e para onde vão os avisos. */
export function IntegrationsSection() {
  const { guildId, data } = useDashboardContext();
  const allowed = data.guild.canManageAccess;
  const [state, setState] = useState<IntegrationsState | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [secret, setSecret] = useState<{ label: string; value: string } | null>(null);

  const load = useCallback(async () => {
    try { setState(await dashboardApi.integrations(guildId)); setStatus(''); }
    catch (reason) { setStatus(describeError(reason)); }
  }, [guildId]);
  useEffect(() => { if (allowed) void load(); }, [allowed, load]);

  const change: Change = async (action, input, done) => {
    setBusy(true); setStatus('Salvando…'); setSecret(null);
    try {
      const result = await dashboardApi.changeIntegration(guildId, action, input);
      if (result.key) setSecret({ label: 'Chave da API', value: result.key });
      if (result.secret) setSecret({ label: 'Segredo do webhook', value: result.secret });
      if (action === 'save' && result.id) setOpen(result.id);
      await load(); setStatus(done); return true;
    } catch (reason) { setStatus(describeError(reason, FIELDS)); return false; }
    finally { setBusy(false); }
  };

  if (!allowed) return <p className="bd-guidance">Só o dono do servidor e o suporte global gerenciam integrações: uma chave age no servidor sem ninguém por perto.</p>;
  if (!state) return <><p role="status">{status || 'Carregando…'}</p>{status && <button type="button" className="bd-button bd-button--quiet" onClick={() => void load()}>Tentar de novo</button>}</>;

  return <>
    {!state.apiEnabled && <p className="bd-guidance">A API ainda não está aberta neste site. Dá para preparar tudo aqui; as chaves passam a responder quando o suporte abrir. Os webhooks já funcionam.</p>}
    <p role="status">{status}</p>
    {secret && <Secret {...secret} onClose={() => setSecret(null)} />}
    <section className="bd-editor" aria-label="Integrações" aria-busy={busy}>
      <header><div><h2>Suas integrações</h2><small>Uma para cada sistema (servidor FiveM, site, n8n). Assim dá para cortar um sem mexer nos outros.</small></div></header>
      {state.integrations.length > 0 && <div className="bd-collection-list">{state.integrations.map((item) => <article key={item.id} className="bd-collection-item" aria-label={item.name}>
        <div className="bd-item-row">
          <div className="bd-item-heading"><strong>{item.name}</strong><small>{item.enabled ? 'Ligada' : 'Desligada'} · {item.scopes.length} {item.scopes.length === 1 ? 'permissão' : 'permissões'} · {item.requestsToday} de {item.dailyQuota} pedidos hoje</small></div>
          <div className="bd-item-actions">
            <button type="button" className="is-quiet" aria-expanded={open === item.id} onClick={() => setOpen(open === item.id ? null : item.id)}>{open === item.id ? 'Fechar' : 'Configurar'}</button>
            <button type="button" className="is-danger" aria-label={`Apagar ${item.name}`} disabled={busy}
              onClick={() => { if (window.confirm(`Apagar ${item.name}? As chaves param na hora, e os webhooks e o histórico somem.`)) void change('delete', { id: item.id }, 'Integração apagada.'); }}><Trash2 /></button>
          </div>
        </div>
      </article>)}</div>}
      <div className="bd-card-actions"><button type="button" className="bd-button bd-button--primary" disabled={busy || open === 'new'} onClick={() => setOpen('new')}>Nova integração</button></div>
    </section>
    {open === 'new' && <SettingsForm key="new" draft={NEW} state={state} busy={busy} change={change} />}
    {state.integrations.filter(({ id }) => id === open).map((item) => <Fragment key={item.id}>
      <SettingsForm draft={item} state={state} busy={busy} change={change} />
      <Keys integration={item} busy={busy} change={change} />
      <Webhooks integration={item} events={state.events} busy={busy} change={change} />
      <History guildId={guildId} integration={item} busy={busy} change={change} />
    </Fragment>)}
  </>;
}

function Secret({ label, value, onClose }: { label: string; value: string; onClose: () => void }) {
  const id = useId();
  const [note, setNote] = useState('');
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setNote('Copiado.'); }
    catch { setNote('Não deu para copiar. Selecione o texto e copie.'); }
  };
  return <section className="bd-editor" aria-label="Guarde agora"><div className="bd-editor-body">
    <div className="bd-field"><label htmlFor={id}>{label}</label><small>Guarde agora: ela não aparece de novo. Se perder, crie outra.</small>
      <div className="bd-inline"><input id={id} readOnly value={value} onFocus={(event) => event.target.select()} />
        <button type="button" className="bd-button bd-button--primary" onClick={() => void copy()}><Copy /> Copiar</button>
        <button type="button" className="bd-button bd-button--quiet" onClick={onClose}>Já guardei</button></div></div>
    <p role="status">{note}</p>
  </div></section>;
}

function SettingsForm({ draft: saved, state, busy, change }: { draft: Draft; state: IntegrationsState; busy: boolean; change: Change }) {
  const id = useId();
  const [draft, setDraft] = useState(saved);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const { name, enabled, scopes, allowedRoleIds, allowedChannelIds, ratePerMinute, dailyQuota } = draft;
    void change('save', { id: draft.id, name, enabled, scopes, allowedRoleIds, allowedChannelIds, ratePerMinute, dailyQuota }, 'Integração salva.');
  };
  const number = (key: 'ratePerMinute' | 'dailyQuota', label: string, max: number) => <div className="bd-field"><label htmlFor={`${id}-${key}`}>{label}</label>
    <input id={`${id}-${key}`} type="number" min={1} max={max} required value={draft[key]} disabled={busy} onChange={(event) => setDraft({ ...draft, [key]: event.target.valueAsNumber || 0 })} /></div>;
  const has = (...scopes: string[]) => scopes.some((scope) => draft.scopes.includes(scope));

  return <section className="bd-editor" aria-label="Permissões">
    <header><div><h2>{draft.id ? 'Permissões e limites' : 'Nova integração'}</h2><small>Marque só o que o outro sistema precisa. Vale para todas as chaves desta integração, na hora.</small></div></header>
    <form onSubmit={submit}>
      <div className="bd-editor-grid">
        <div className="bd-field"><label htmlFor={`${id}-name`}>Nome</label><input id={`${id}-name`} required maxLength={60} placeholder="Servidor FiveM" value={draft.name} disabled={busy} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></div>
        <label className="bd-toggle"><span><strong>Ligada</strong><small>Desligada, as chaves e os webhooks param sem serem apagados.</small></span>
          <input type="checkbox" checked={draft.enabled} disabled={busy} onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })} /></label>
        {Object.entries(state.scopes).map(([scope, label]) => <label key={scope} className="bd-toggle"><span><strong>{label}</strong><small>{scope}</small></span>
          <input type="checkbox" checked={draft.scopes.includes(scope)} disabled={busy} onChange={(event) => setDraft({ ...draft, scopes: toggled(draft.scopes, scope, event.target.checked) })} /></label>)}
        {has('roles:write') && <div className="bd-field"><span>Cargos que ela pode dar e tirar</span><small>Cargos com permissão de moderação ou administração são recusados pelo bot, mesmo que estejam aqui.</small>
          <ValuePicker menu={{ type: 6, max_values: 50 }} label="Adicionar cargo" values={draft.allowedRoleIds} disabled={busy} onChange={(allowedRoleIds) => setDraft({ ...draft, allowedRoleIds })} /></div>}
        {has('messages:write', 'charges:write') && <div className="bd-field"><span>Canais em que ela pode publicar</span><small>Vale para mensagens e cobranças.</small>
          <ValuePicker menu={{ type: 8, max_values: 50, channel_types: [0, 5] }} label="Adicionar canal" values={draft.allowedChannelIds} disabled={busy} onChange={(allowedChannelIds) => setDraft({ ...draft, allowedChannelIds })} /></div>}
        {number('ratePerMinute', 'Pedidos por minuto', 120)}
        {number('dailyQuota', 'Pedidos por dia', 20_000)}
      </div>
      <footer><button type="submit" disabled={busy}>{draft.id ? 'Salvar' : 'Criar integração'}</button></footer>
    </form>
  </section>;
}

function Keys({ integration, busy, change }: { integration: Integration; busy: boolean; change: Change }) {
  const id = useId();
  const [days, setDays] = useState('90');
  const rotate = (key: IntegrationKey, graceHours: number) => void change('key-rotate', { id: key.id, graceHours },
    graceHours ? `Chave nova criada. A antiga funciona por mais ${graceHours}h.` : 'Chave nova criada. A antiga já parou.');
  return <section className="bd-editor" aria-label="Chaves da API">
    <header><div><h2>Chaves da API</h2><small>Vão no cabeçalho Authorization de cada pedido. Quem tem a chave faz tudo que está marcado acima: não coloque em código que roda no navegador ou no cliente do jogo.</small></div></header>
    {integration.keys.length > 0 && <div className="bd-collection-list">{integration.keys.map((key) => <article key={key.id} className="bd-collection-item" aria-label={`Chave ${key.id}`}><div className="bd-item-row">
      <div className="bd-item-heading"><strong>bbk_{key.id}…</strong><small>{KEY_STATUS[key.status]} · criada em {when(key.createdAt)}{key.expiresAt && ` · ${key.status === 'expired' ? 'venceu' : 'vence'} em ${when(key.expiresAt)}`} · {key.lastUsedAt ? `usada em ${when(key.lastUsedAt)}` : 'nunca usada'}</small></div>
      {key.status === 'active' && <div className="bd-item-actions">
        <button type="button" className="is-quiet" disabled={busy} onClick={() => rotate(key, 24)}>Trocar com 24h de folga</button>
        <button type="button" className="is-quiet" disabled={busy} onClick={() => { if (window.confirm('Trocar agora? A chave atual para na hora.')) rotate(key, 0); }}>Trocar agora</button>
        <button type="button" className="is-danger" disabled={busy} onClick={() => { if (window.confirm('Revogar esta chave? Ela para na hora e não volta.')) void change('key-revoke', { id: key.id }, 'Chave revogada.'); }}>Revogar</button>
      </div>}
    </div></article>)}</div>}
    <form onSubmit={(event) => { event.preventDefault(); void change('key-create', { integrationId: integration.id, expiresInDays: days ? Number(days) : null }, 'Chave criada.'); }}>
      <div className="bd-field"><label htmlFor={`${id}-days`}>Validade</label><SelectField id={`${id}-days`} label="Validade" value={days} options={EXPIRY} disabled={busy} onChange={setDays} /></div>
      <footer><button type="submit" disabled={busy}>Criar chave</button></footer>
    </form>
  </section>;
}

function Webhooks({ integration, events, busy, change }: { integration: Integration; events: Record<string, string>; busy: boolean; change: Change }) {
  const [editing, setEditing] = useState<string | null>(null);
  const finish = async (webhook: Omit<IntegrationWebhook, 'id' | 'integrationId'> & { id?: string }) => {
    if (await change('webhook-save', { ...webhook, integrationId: integration.id }, 'Webhook salvo.')) setEditing(null);
  };
  return <section className="bd-editor" aria-label="Webhooks">
    <header><div><h2>Webhooks</h2><small>O bot avisa o seu sistema quando algo acontece. Cada aviso vai assinado e é tentado de novo por cerca de um dia se o destino falhar.</small></div></header>
    {integration.webhooks.length > 0 && <div className="bd-collection-list">{integration.webhooks.map((hook) => <article key={hook.id} className="bd-collection-item" aria-label={hook.url}><div className="bd-item-row">
      <div className="bd-item-heading"><strong>{hook.url}</strong><small>{hook.enabled ? 'Ligado' : 'Desligado'} · {hook.events.map((event) => events[event] ?? event).join(', ')}</small></div>
      <div className="bd-item-actions">
        <button type="button" className="is-quiet" disabled={busy || !hook.enabled || !integration.enabled} onClick={() => void change('webhook-test', { id: hook.id }, 'Teste na fila. O resultado aparece no histórico em alguns segundos.')}>Testar</button>
        <button type="button" className="is-quiet" aria-expanded={editing === hook.id} onClick={() => setEditing(editing === hook.id ? null : hook.id)}>Editar</button>
        <button type="button" className="is-quiet" disabled={busy} onClick={() => { if (window.confirm('Trocar o segredo? O destino precisa receber o novo antes de conferir as próximas assinaturas.')) void change('webhook-secret', { id: hook.id }, 'Segredo trocado.'); }}>Trocar segredo</button>
        <button type="button" className="is-danger" aria-label={`Apagar ${hook.url}`} disabled={busy} onClick={() => { if (window.confirm('Apagar este webhook e o histórico dele?')) void change('webhook-delete', { id: hook.id }, 'Webhook apagado.'); }}><Trash2 /></button>
      </div>
    </div>{editing === hook.id && <WebhookForm webhook={hook} events={events} busy={busy} onSave={finish} />}</article>)}</div>}
    {editing === 'new' ? <WebhookForm webhook={{ url: '', events: [], enabled: true }} events={events} busy={busy} onSave={finish} />
      : <div className="bd-card-actions"><button type="button" className="bd-button bd-button--primary" disabled={busy} onClick={() => setEditing('new')}>Novo webhook</button></div>}
  </section>;
}

function WebhookForm({ webhook, events, busy, onSave }: {
  webhook: { id?: string; url: string; events: string[]; enabled: boolean }; events: Record<string, string>; busy: boolean;
  onSave: (webhook: { id?: string; url: string; events: string[]; enabled: boolean }) => Promise<void>;
}) {
  const id = useId();
  const [draft, setDraft] = useState({ id: webhook.id, url: webhook.url, events: webhook.events, enabled: webhook.enabled });
  return <form onSubmit={(event) => { event.preventDefault(); void onSave(draft); }}>
    <div className="bd-editor-grid">
      <div className="bd-field bd-field--wide"><label htmlFor={`${id}-url`}>Endereço</label><small>Começa com https:// e precisa ser público. Endereço de rede interna não funciona.</small>
        <input id={`${id}-url`} type="url" required maxLength={500} pattern="https://.+" placeholder="https://seusite.com/webhooks/bot" value={draft.url} disabled={busy} onChange={(event) => setDraft({ ...draft, url: event.target.value })} /></div>
      {Object.entries(events).map(([type, label]) => <label key={type} className="bd-toggle"><span><strong>{label}</strong><small>{type}</small></span>
        <input type="checkbox" checked={draft.events.includes(type)} disabled={busy} onChange={(event) => setDraft({ ...draft, events: toggled(draft.events, type, event.target.checked) })} /></label>)}
      <label className="bd-toggle"><span><strong>Ligado</strong></span><input type="checkbox" checked={draft.enabled} disabled={busy} onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })} /></label>
    </div>
    <footer><button type="submit" disabled={busy || draft.events.length === 0}>Salvar webhook</button></footer>
  </form>;
}

function History({ guildId, integration, busy, change }: { guildId: string; integration: Integration; busy: boolean; change: Change }) {
  const [history, setHistory] = useState<IntegrationHistory | null>(null);
  const [status, setStatus] = useState('');
  const load = async () => {
    setStatus('Buscando…');
    try { setHistory(await dashboardApi.integrationHistory(guildId, integration.id)); setStatus(''); }
    catch (reason) { setStatus(describeError(reason)); }
  };
  const nameOf = (webhookId: string) => { try { return new URL(integration.webhooks.find(({ id }) => id === webhookId)!.url).hostname; } catch { return 'webhook'; } };
  return <section className="bd-editor" aria-label="Histórico">
    <header><div><h2>Histórico</h2><small>Os 50 pedidos e avisos mais recentes. Tudo some depois de 30 dias.</small></div>
      <button type="button" className="bd-button bd-button--quiet" onClick={() => void load()}>{history ? 'Atualizar' : 'Ver histórico'}</button></header>
    <div className="bd-editor-body">
      {status && <p role="status">{status}</p>}
      {history && <>
        <h3>Avisos enviados</h3>
        {history.deliveries.length === 0 ? <p>Nenhum aviso ainda.</p> : <div className="bd-collection-list">{history.deliveries.map((item) => <div key={item.id} className="bd-collection-item"><div className="bd-item-row">
          <div className="bd-item-heading"><strong>{item.eventType}</strong>
            <small>{DELIVERY_STATUS[item.status]}{item.lastStatus ? ` (${item.lastStatus})` : ''}{item.lastError && `: ${DELIVERY_ERRORS[item.lastError] ?? item.lastError}`}{item.status === 'pending' && item.attempts > 0 && `. Nova tentativa em ${when(item.nextAttemptAt)}`}</small>
            <small>{when(item.createdAt)} · {nameOf(item.webhookId)}</small></div>
          {item.status !== 'pending' && <div className="bd-item-actions"><button type="button" className="is-quiet" disabled={busy} aria-label={`Reenviar ${item.eventType} de ${when(item.createdAt)}`} onClick={async () => { if (await change('redeliver', { id: item.id }, 'Aviso de volta na fila.')) void load(); }}>Reenviar</button></div>}
        </div></div>)}</div>}
        <h3>Pedidos à API</h3>
        {history.requests.length === 0 ? <p>Nenhum pedido ainda.</p> : <div className="bd-collection-list">{history.requests.map((item) => <div key={item.id} className="bd-collection-item"><div className="bd-item-heading"><strong>{item.operation}</strong>
          <small>{item.httpStatus ?? 'em andamento'}{item.errorCode && ` ${item.errorCode}`}{item.durationMs !== null && ` · ${item.durationMs} ms`}</small>
          <small>{when(item.createdAt)} · bbk_{item.keyId}…</small></div></div>)}</div>}
        <h3>Pedidos por dia</h3>
        {history.usage.length === 0 ? <p>Nenhum pedido nos últimos 30 dias.</p> : <table className="bd-figures-table"><thead><tr><th scope="col">Dia (UTC)</th><th scope="col">Pedidos</th></tr></thead>
          <tbody>{history.usage.map(({ day, requests }) => <tr key={day}><td>{day.split('-').reverse().join('/')}</td><td>{requests}</td></tr>)}</tbody></table>}
      </>}
    </div>
  </section>;
}
