import { AlertTriangle, Bot, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { dashboardApi, DashboardApiError, type HostedBot } from '../features/bot-dashboard/api';
import '../features/bot-dashboard/dashboard.css';
import '../features/bot-dashboard/editors.css';

function statusOf(bot: HostedBot): { label: string; good: boolean } {
  if (!bot.enabled) return { label: 'Suspenso', good: false };
  if (!bot.status) return { label: 'Aguardando a instalação', good: false };
  if (!bot.statusFresh) return { label: 'Instalação sem resposta', good: false };
  if (bot.status === 'online') return { label: 'Online', good: true };
  return { label: bot.status === 'error' ? 'Com erro' : 'Conectando', good: false };
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Falha na solicitação.');

export default function HostedBots() {
  const [bots, setBots] = useState<HostedBot[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'unauthorized' | 'forbidden' | 'error'>('loading');
  const [clientName, setClientName] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    try {
      setBots(await dashboardApi.hostedBots());
      setState('ready');
    } catch (error) {
      const status = error instanceof DashboardApiError ? error.status : 0;
      // Uma falha passageira na atualização automática não apaga a lista que já está na tela.
      setState((current) => (status === 401 ? 'unauthorized' : status === 403 ? 'forbidden' : current === 'ready' ? current : 'error'));
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 15_000);
    return () => clearInterval(timer);
  }, [load]);

  const run = async (action: () => Promise<string>) => {
    setBusy(true); setMessage('');
    try { setMessage(await action()); await load(); }
    catch (error) { setMessage(messageOf(error)); }
    finally { setBusy(false); }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const saved = await dashboardApi.saveHostedBot(token, clientName);
      setToken(''); setClientName('');
      if (!saved.created) return `Token de ${saved.botName} atualizado.`;
      if (saved.enabled) return `${saved.botName} cadastrado. Ele entra no ar em até um minuto.`;
      return `${saved.botName} já tinha dados e entrou suspenso. Se ele ainda roda em outro lugar, desligue lá e copie o banco local para data/bots/${saved.botUserId}.db antes de ativar.`;
    });
  };

  const toggle = (bot: HostedBot) => {
    if (bot.enabled && !window.confirm(`Suspender ${bot.clientName}? O bot fica offline e os dados são mantidos.`)) return;
    void run(async () => {
      await dashboardApi.setHostedBot(bot.botUserId, !bot.enabled);
      return bot.enabled ? `${bot.clientName} suspenso.` : `${bot.clientName} ativado. Ele entra no ar em até um minuto.`;
    });
  };

  const remove = (bot: HostedBot) => {
    if (!window.confirm(`Remover ${bot.clientName}? O token é apagado e o bot fica offline. As configurações dos servidores são mantidas.`)) return;
    void run(async () => { await dashboardApi.removeHostedBot(bot.botUserId); return `${bot.clientName} removido.`; });
  };

  return (
    <div className="bd-picker-page">
      <header className="bd-picker-brand"><span><Bot /> BaseBot</span><Link to="/dashboard">Voltar aos servidores</Link></header>
      <main className="bd-picker-content">
        <div className="bd-picker-heading"><p>Suporte global</p><h1>Bots dos clientes</h1><span>Todos rodam na mesma instalação. Só você vê esta página.</span></div>
        {state === 'loading' && <div className="bd-skeleton-list" aria-label="Carregando bots">{[0, 1, 2].map((item) => <span key={item} />)}</div>}
        {state === 'unauthorized' && <div className="bd-empty"><Bot /><h2>Entre para gerenciar os bots</h2><p>Use a conta do Discord com permissão global.</p><a className="bd-button bd-button--primary" href="/api/dashboard-login?returnTo=/dashboard/bots">Entrar com Discord</a></div>}
        {state === 'forbidden' && <div className="bd-empty"><AlertTriangle /><h2>Acesso restrito</h2><p>Só o suporte global gerencia os bots.</p></div>}
        {state === 'error' && <div className="bd-empty"><AlertTriangle /><h2>Não foi possível carregar os bots</h2><p>Nada foi alterado.</p><button className="bd-button bd-button--quiet" type="button" onClick={() => void load()}><RefreshCw /> Tentar novamente</button></div>}
        {state === 'ready' && <>
          <div className="bd-guild-list">
            {bots.length === 0 && <p className="bd-empty">Nenhum bot cadastrado.</p>}
            {bots.map((bot) => {
              const status = statusOf(bot);
              return (
                <article className="bd-guild-row" key={bot.id}>
                  <div className="bd-guild-main">
                    <div className="bd-guild-title">
                      <h2>{bot.clientName}</h2>
                      <span className={`bd-status ${status.good ? 'is-good' : 'is-warning'}`}><span aria-hidden="true" />{status.label}</span>
                    </div>
                    <p>{bot.guilds.length > 0 ? bot.guilds.join(', ') : 'Nenhum servidor no momento'}</p>
                    {bot.enabled && bot.statusDetail && <p role="alert">{bot.statusDetail}</p>}
                  </div>
                  <button className="bd-button bd-button--quiet" type="button" disabled={busy} aria-label={`${bot.enabled ? 'Suspender' : 'Ativar'} ${bot.clientName}`} onClick={() => toggle(bot)}>{bot.enabled ? 'Suspender' : 'Ativar'}</button>
                  <button className="bd-button bd-button--quiet" type="button" disabled={busy} aria-label={`Remover ${bot.clientName}`} onClick={() => remove(bot)}>Remover</button>
                </article>
              );
            })}
          </div>
          <section className="bd-editor" aria-labelledby="add-bot">
            <header><div><p>Cadastro</p><h2 id="add-bot">Adicionar bot ou trocar token</h2></div></header>
            <form onSubmit={submit}>
              <div className="bd-editor-grid">
                <label className="bd-field"><span>Cliente</span><input required maxLength={80} value={clientName} disabled={busy} onChange={(event) => setClientName(event.target.value)} /></label>
                <label className="bd-field"><span>Token do bot</span><input required type="password" autoComplete="off" value={token} disabled={busy} onChange={(event) => setToken(event.target.value)} /></label>
              </div>
              <footer><span role="status">{message}</span><button type="submit" disabled={busy}>{busy ? 'Salvando…' : 'Salvar bot'}</button></footer>
            </form>
          </section>
        </>}
      </main>
    </div>
  );
}
