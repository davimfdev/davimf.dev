import { AlertTriangle, Bot, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { dashboardApi, DashboardApiError } from '../features/bot-dashboard/api';
import { GuildPicker } from '../features/bot-dashboard/GuildPicker';
import type { DashboardGuild } from '../features/bot-dashboard/types';
import '../features/bot-dashboard/dashboard.css';

export default function Dashboard() {
  const [guilds, setGuilds] = useState<DashboardGuild[]>([]);
  const [support, setSupport] = useState(false);
  const [state, setState] = useState<'loading' | 'ready' | 'unauthorized' | 'error'>('loading');

  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState('');

  const load = useCallback(async () => {
    setState('loading');
    try {
      const result = await dashboardApi.guilds();
      setGuilds(result);
      setState('ready');
    } catch (error) {
      setState(error instanceof DashboardApiError && error.status === 401 ? 'unauthorized' : 'error');
    }
  }, []);

  async function sync() {
    setSyncing(true);
    setSyncResult('');
    try {
      let current = await dashboardApi.syncGuilds();
      const before = new Map(current.map((guild) => [guild.id, guild.lastSeenAt]));
      let silent = current;
      // O bot confere pedidos a cada 5 s; quem não der sinal novo em 21 s está fora do ar ou desatualizado.
      for (let attempt = 0; attempt < 7 && silent.length > 0; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 3000));
        current = await dashboardApi.guilds();
        setGuilds(current);
        silent = current.filter((guild) => guild.lastSeenAt === before.get(guild.id));
      }
      setSyncResult(silent.length === 0 ? 'Todos os servidores responderam.'
        : `${current.length - silent.length} de ${current.length} responderam. Sem resposta: ${silent.map((guild) => guild.name).join(', ')}. O bot deles está desligado ou desatualizado.`);
    } catch {
      setSyncResult('Não foi possível sincronizar. Tente de novo em instantes.');
    } finally {
      setSyncing(false);
    }
  }

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { dashboardApi.session().then((session) => setSupport(session.support === true)).catch(() => {}); }, []);

  return (
    <div className="bd-picker-page">
      <header className="bd-picker-brand"><span><Bot /> BaseBot</span><a href="/">Voltar ao davimf.dev</a></header>
      <main className="bd-picker-content">
        <div className="bd-picker-heading"><p>Painel de configuração</p><h1>Seus servidores</h1><span>Escolha onde deseja revisar a saúde e configurar o BaseBot.</span>
          {state === 'ready' && guilds.length > 0 && <button className="bd-button bd-button--quiet" type="button" disabled={syncing} onClick={() => void sync()}><RefreshCw aria-hidden="true" size={16} /> {syncing ? 'Sincronizando…' : 'Sincronizar agora'}</button>}
          {support && <Link className="bd-button bd-button--quiet" to="/dashboard/bots">Bots dos clientes</Link>}
          {support && <Link className="bd-button bd-button--quiet" to="/dashboard/billing">Assinaturas</Link>}
          <span role="status">{syncResult}</span></div>
        {state === 'loading' && <div className="bd-skeleton-list" aria-label="Carregando servidores">{[0, 1, 2].map((item) => <span key={item} />)}</div>}
        {state === 'ready' && <GuildPicker guilds={guilds} />}
        {state === 'unauthorized' && (
          <div className="bd-empty"><Bot /><h2>Entre para acessar o painel</h2><p>A autenticação acontece no Discord e sua sessão fica protegida no servidor.</p><a className="bd-button bd-button--primary" href="/api/dashboard-login?returnTo=/dashboard">Entrar com Discord</a></div>
        )}
        {state === 'error' && (
          <div className="bd-empty"><AlertTriangle /><h2>Não foi possível carregar os servidores</h2><p>O painel encontrou uma falha temporária. Suas configurações não foram alteradas.</p><button className="bd-button bd-button--quiet" type="button" onClick={() => void load()}><RefreshCw /> Tentar novamente</button></div>
        )}
      </main>
    </div>
  );
}
