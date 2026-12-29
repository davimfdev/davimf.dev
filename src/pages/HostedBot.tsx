import { AlertTriangle, Bot, Copy, Plus, RefreshCw, X } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { dashboardApi, DashboardApiError, describeError, type BotActivity, type HostedBotDetails } from '../features/bot-dashboard/api';
import { GuildIcon } from '../features/bot-dashboard/GuildIcon';
import { hostedBotStatus } from '../features/bot-dashboard/hostedBotStatus';
import { SelectField } from '../features/bot-dashboard/SelectField';
import '../features/bot-dashboard/dashboard.css';
import '../features/bot-dashboard/editors.css';

const MAX_IMAGE_BYTES = 3 * 1024 * 1024; // vira ~4 MB em base64; o servidor aceita pedidos de até 5 MB
const dateTime = (value: string | null) => (value ? new Date(value).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : 'Não informado');
const cdn = (kind: 'avatars' | 'banners', id: string, hash: string | null, size: number) =>
  hash && `https://cdn.discordapp.com/${kind}/${id}/${hash}.${hash.startsWith('a_') ? 'gif' : 'webp'}?size=${size}`;

type SectionProps = { bot: HostedBotDetails; reload: () => Promise<void> };

/** Envia um pedido, mostra a resposta e busca o bot de novo. */
function useManage(botUserId: string, reload: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const run = async (action: string, data: Record<string, unknown>, done: string) => {
    setBusy(true); setMessage('');
    try {
      await dashboardApi.manageHostedBot(botUserId, action, data);
      await reload();
      setMessage(done);
      return true;
    } catch (error) { setMessage(describeError(error)); return false; }
    finally { setBusy(false); }
  };
  return { busy, message, setMessage, run };
}

type Draft = { username?: string; description?: string; tags?: string; avatar?: string | null; banner?: string | null };

function ProfileSection({ bot, reload }: SectionProps) {
  const { busy, message, setMessage, run } = useManage(bot.botUserId, reload);
  const [draft, setDraft] = useState<Draft>({}); // só o que mudou; é o que vai para o servidor
  const { profile } = bot;
  const edit = (change: Draft) => setDraft((current) => ({ ...current, ...change }));
  const avatar = draft.avatar !== undefined ? draft.avatar : cdn('avatars', bot.botUserId, profile.avatar, 128);
  const banner = draft.banner !== undefined ? draft.banner : cdn('banners', bot.botUserId, profile.banner, 1024);

  const pick = (field: 'avatar' | 'banner', input: HTMLInputElement) => {
    const file = input.files?.[0];
    input.value = ''; // permite escolher o mesmo arquivo de novo
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/gif'].includes(file.type)) return setMessage('Escolha um PNG, JPG ou GIF.');
    if (file.size > MAX_IMAGE_BYTES) return setMessage('A imagem passou de 3 MB.');
    const reader = new FileReader();
    reader.onload = () => { setMessage(''); edit({ [field]: String(reader.result) }); };
    reader.onerror = () => setMessage('Não foi possível ler a imagem.');
    reader.readAsDataURL(file);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const { tags, ...rest } = draft;
    const data = { ...rest, ...(tags !== undefined && { tags: tags.split(',').map((tag) => tag.trim()).filter(Boolean) }) };
    if (await run('profile', data, 'Perfil atualizado.')) setDraft({});
  };

  const imageButtons = (field: 'avatar' | 'banner', label: string, current: string | null) => <div className="bd-inline">
    <label className="bd-button bd-button--quiet bd-file">Trocar {label}
      <input type="file" accept="image/png,image/jpeg,image/gif" disabled={busy} onChange={(event) => pick(field, event.target)} /></label>
    {current && <button type="button" className="bd-button bd-button--quiet" disabled={busy} onClick={() => edit({ [field]: null })}>Remover {label}</button>}
  </div>;

  return <section className="bd-editor" aria-labelledby="profile">
    <header><div><h2 id="profile">Perfil</h2><small>Vale em todos os servidores. O Discord aceita cerca de 2 trocas de nome e de foto por hora.</small></div></header>
    <div className="bd-bot-profile">
      <div className="bd-bot-banner">{banner && <img src={banner} alt="Banner do bot" />}</div>
      <div className="bd-bot-avatar">{avatar ? <img src={avatar} alt="Foto do bot" /> : <Bot aria-label="Sem foto" />}</div>
      <div className="bd-bot-images">{imageButtons('avatar', 'foto', avatar)}{imageButtons('banner', 'banner', banner)}</div>
    </div>
    <form onSubmit={(event) => void submit(event)}>
      <div className="bd-editor-grid">
        <label className="bd-field"><span>Nome</span><input required minLength={2} maxLength={32} value={draft.username ?? profile.username} disabled={busy} onChange={(event) => edit({ username: event.target.value })} /></label>
        <label className="bd-field"><span>Tags</span><input placeholder="Até 5, separadas por vírgula" maxLength={110} value={draft.tags ?? profile.tags.join(', ')} disabled={busy} onChange={(event) => edit({ tags: event.target.value })} /></label>
        <label className="bd-field bd-field--wide"><span>Sobre mim</span><textarea maxLength={400} value={draft.description ?? profile.description} disabled={busy} onChange={(event) => edit({ description: event.target.value })} /></label>
      </div>
      <footer><span role="status">{message}</span><button type="submit" disabled={busy || Object.keys(draft).length === 0}>{busy ? 'Salvando…' : 'Salvar perfil'}</button></footer>
    </form>
  </section>;
}

const statuses = [{ value: 'online', label: 'Online' }, { value: 'idle', label: 'Ausente' }, { value: 'dnd', label: 'Não perturbe' }, { value: 'invisible', label: 'Invisível' }];
const activities = [{ value: 'custom', label: 'Só o texto' }, { value: 'playing', label: 'Jogando' }, { value: 'watching', label: 'Assistindo' }, { value: 'listening', label: 'Ouvindo' }, { value: 'competing', label: 'Competindo' }];

const durations = [[15, '15 segundos'], [30, '30 segundos'], [60, '1 minuto'], [120, '2 minutos'], [300, '5 minutos'], [600, '10 minutos'], [1800, '30 minutos'], [3600, '1 hora']]
  .map(([seconds, label]) => ({ value: String(seconds), label: String(label) }));

function PresenceSection({ bot, reload }: SectionProps) {
  const { busy, message, run } = useManage(bot.botUserId, reload);
  const [status, setStatus] = useState(bot.presence.status);
  const [items, setItems] = useState(bot.presence.activities);
  const change = (index: number, part: Partial<BotActivity>) => setItems(items.map((item, i) => (i === index ? { ...item, ...part } : item)));
  const active = items.filter((item) => item.active).length;
  const summary = active === 0 ? 'Nenhuma ativa: o bot fica sem atividade.'
    : active === 1 ? 'Uma ativa: ela fica fixa.' : `${active} ativas: o bot passa por elas nesta ordem, sem parar.`;
  return <section className="bd-editor" aria-labelledby="presence">
    <header><div><h2 id="presence">Status e atividade</h2><small>O que aparece embaixo do nome do bot na lista de membros.</small></div></header>
    <form onSubmit={(event) => { event.preventDefault(); void run('presence', { status, activities: items }, bot.enabled ? 'Salvo. O bot aplica em até 15 segundos.' : 'Salvo. Vale quando o bot for ativado.'); }}>
      <div className="bd-editor-grid">
        <div className="bd-field"><span>Status</span><SelectField id="presence-status" label="Status" value={status} options={statuses} disabled={busy} onChange={(value) => setStatus(value || 'online')} /></div>
        <div className="bd-field bd-field--wide"><span>Atividades</span><small>{summary}</small>
          <div className="bd-rules">
            {items.map((item, index) => <div className="bd-rule bd-activity" key={index} role="group" aria-label={`Atividade ${index + 1}`}>
              <label><input type="checkbox" checked={item.active} disabled={busy} onChange={(event) => change(index, { active: event.target.checked })} /> Ativa</label>
              <SelectField id={`activity-type-${index}`} label={`Tipo da atividade ${index + 1}`} value={item.type} options={activities} disabled={busy} onChange={(type) => change(index, { type: type || 'custom' })} />
              <input required maxLength={128} aria-label={`Texto da atividade ${index + 1}`} placeholder="Texto" value={item.text} disabled={busy} onChange={(event) => change(index, { text: event.target.value })} />
              {active > 1 && item.active && <SelectField id={`activity-time-${index}`} label={`Tempo da atividade ${index + 1}`} value={String(item.seconds)} options={durations} disabled={busy} onChange={(seconds) => change(index, { seconds: Number(seconds) || 30 })} />}
              <button type="button" className="bd-icon-button" aria-label={`Remover atividade ${index + 1}`} disabled={busy} onClick={() => setItems(items.filter((_, i) => i !== index))}><X /></button>
            </div>)}
            <button type="button" className="bd-button bd-button--quiet" disabled={busy || items.length >= 20} onClick={() => setItems([...items, { type: 'custom', text: '', active: true, seconds: 30 }])}><Plus /> Adicionar atividade</button>
          </div>
        </div>
      </div>
      <footer><span role="status">{message}</span><button type="submit" disabled={busy}>{busy ? 'Salvando…' : 'Salvar status'}</button></footer>
    </form>
  </section>;
}

function GuildsSection({ bot, reload }: SectionProps) {
  const { busy, message, setMessage, run } = useManage(bot.botUserId, reload);
  const leave = (guild: HostedBotDetails['guilds'][number]) => {
    if (!window.confirm(`Tirar o bot de ${guild.name}? Ele para de funcionar lá na hora. As configurações ficam guardadas, e para voltar alguém precisa adicioná-lo de novo.`)) return;
    void run('leave', { guildId: guild.id }, `O bot saiu de ${guild.name}.`);
  };
  const copy = () => navigator.clipboard.writeText(bot.inviteUrl).then(() => setMessage('Link copiado.'), () => setMessage('Não foi possível copiar o link.'));
  return <section className="bd-editor" aria-labelledby="guilds">
    <header><div><h2 id="guilds">Servidores</h2><small>{bot.isPublic
      ? 'Quem abrir o link precisa ter a permissão Gerenciar Servidor onde quer colocar o bot.'
      : 'Este bot é privado: só o dono da aplicação consegue adicioná-lo. Para um cliente usar o link, ligue Public Bot no Discord Developer Portal.'}</small></div><span>{bot.guilds.length}</span></header>
    <div className="bd-card-actions">
      <a className="bd-button bd-button--primary" href={bot.inviteUrl} target="_blank" rel="noopener noreferrer"><Plus /> Adicionar em outro servidor</a>
      <button type="button" className="bd-button bd-button--quiet" onClick={() => void copy()}><Copy /> Copiar link</button>
      <span role="status">{message}</span>
    </div>
    <div className="bd-guild-list">
      {bot.guilds.length === 0 && <p className="bd-empty">O bot não está em nenhum servidor.</p>}
      {bot.guilds.map((guild) => <article className="bd-guild-row" key={guild.id}>
        <div className="bd-guild-avatar" aria-hidden="true"><GuildIcon id={guild.id} name={guild.name} icon={guild.icon} /></div>
        <div className="bd-guild-main">
          <div className="bd-guild-title"><h2>{guild.name}</h2></div>
          <p>{guild.members !== null && `${guild.members.toLocaleString('pt-BR')} membros · `}{guild.admin ? 'Administrador' : 'Sem permissão de administrador'}</p>
        </div>
        {guild.configurable && <Link className="bd-button bd-button--quiet" to={`/dashboard/${guild.id}`} aria-label={`Configurar ${guild.name}`}>Configurar</Link>}
        <button type="button" className="bd-button bd-button--quiet" disabled={busy} aria-label={`Sair de ${guild.name}`} onClick={() => leave(guild)}>Sair</button>
      </article>)}
    </div>
  </section>;
}

function InstallSection({ bot, reload }: SectionProps) {
  const { busy, message, run } = useManage(bot.botUserId, reload);
  const [clientName, setClientName] = useState(bot.clientName);
  const restart = () => {
    if (window.confirm('Reiniciar o bot? Ele fica fora do ar por alguns segundos.')) void run('restart', {}, 'Pedido feito. O bot volta em até um minuto.');
  };
  return <section className="bd-editor" aria-labelledby="install">
    <header><div><h2 id="install">Instalação</h2><small>Versão de {dateTime(bot.version)}. Ligado pela última vez em {dateTime(bot.startedAt)}.</small></div></header>
    <form onSubmit={(event) => { event.preventDefault(); void run('rename', { clientName }, 'Nome do cliente salvo.'); }}>
      <label className="bd-field"><span>Cliente</span><input required maxLength={80} value={clientName} disabled={busy} onChange={(event) => setClientName(event.target.value)} /><small>Só aparece neste painel.</small></label>
      <footer><span role="status">{message}</span>
        <button type="button" className="is-quiet" disabled={busy || !bot.enabled} onClick={restart}>Reiniciar bot</button>
        <button type="submit" disabled={busy || clientName.trim() === bot.clientName}>Salvar cliente</button></footer>
    </form>
  </section>;
}

export default function HostedBot() {
  const { botUserId = '' } = useParams();
  const [bot, setBot] = useState<HostedBotDetails | null>(null);
  const [error, setError] = useState<{ status: number; message: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setBot(await dashboardApi.hostedBot(botUserId));
      setError(null);
    } catch (failure) {
      setError({ status: failure instanceof DashboardApiError ? failure.status : 0, message: describeError(failure) });
    }
  }, [botUserId]);
  useEffect(() => { void load(); }, [load]);

  const status = bot && hostedBotStatus(bot);
  return (
    <div className="bd-picker-page">
      <header className="bd-picker-brand"><span><Bot /> BaseBot</span><Link to="/dashboard/bots">Voltar aos bots</Link></header>
      <main className="bd-picker-content">
        {!bot && !error && <div className="bd-skeleton-list" aria-label="Carregando bot">{[0, 1, 2].map((item) => <span key={item} />)}</div>}
        {error?.status === 401 && <div className="bd-empty"><Bot /><h2>Entre para gerenciar o bot</h2><p>Use a conta do Discord com permissão global.</p><a className="bd-button bd-button--primary" href={`/api/dashboard-login?returnTo=${encodeURIComponent(`/dashboard/bots/${botUserId}`)}`}>Entrar com Discord</a></div>}
        {error && error.status !== 401 && !bot && <div className="bd-empty"><AlertTriangle /><h2>Não foi possível abrir este bot</h2><p>{error.message}</p><button className="bd-button bd-button--quiet" type="button" onClick={() => void load()}><RefreshCw /> Tentar novamente</button></div>}
        {bot && status && error?.status !== 401 && <>
          <div className="bd-picker-heading"><p>{bot.clientName}</p><h1>{bot.profile.username}</h1>
            <span className={`bd-status ${status.good ? 'is-good' : 'is-warning'}`}><span aria-hidden="true" />{status.label}</span>
            {bot.enabled && bot.statusDetail && <span role="alert">{bot.statusDetail}</span>}
            {error && <span role="alert">Não foi possível atualizar os dados: {error.message}</span>}
            <button className="bd-button bd-button--quiet" type="button" onClick={() => void load()}><RefreshCw /> Atualizar</button></div>
          <ProfileSection bot={bot} reload={load} />
          <PresenceSection bot={bot} reload={load} />
          <GuildsSection bot={bot} reload={load} />
          <InstallSection bot={bot} reload={load} />
        </>}
      </main>
    </div>
  );
}
