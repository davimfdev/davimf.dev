import { AlertTriangle, Bot, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom';
import { dashboardApi, DashboardApiError, waitForBot, type GuildConfigResponse } from '../features/bot-dashboard/api';
import { DashboardShell } from '../features/bot-dashboard/DashboardShell';
import { memberPages } from '../features/bot-dashboard/memberPages';
import { dashboardSections } from '../features/bot-dashboard/sections';
import { applyConfigChanges, configDiff, mergeConfigColumn, collectionKeyFor, applyCollectionMutation } from '../features/bot-dashboard/optimistic';
import type { DashboardAccessMap, DashboardContext } from '../features/bot-dashboard/dashboardContext';
import type { MemberPage, RoleOption } from '../features/bot-dashboard/types';
import '../features/bot-dashboard/editors.css';
import '../features/bot-dashboard/community.css';
import '../features/bot-dashboard/botScreen.css';

/** Remonta ao trocar de servidor: um salvamento ainda em andamento não pode cair nos dados do outro. */
export default function BotConfig() {
  const { guildId = '' } = useParams();
  return <GuildConfig key={guildId} guildId={guildId} />;
}

function GuildConfig({ guildId }: { guildId: string }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [data, setData] = useState<GuildConfigResponse | null>(null);
  const [error, setError] = useState<DashboardApiError | null>(null);
  const [loading, setLoading] = useState(true);
  const [memberPage, setMemberPage] = useState<MemberPage | null>(null);
  const [accessMap, setAccessMap] = useState<DashboardAccessMap>({ users: [], roles: [] });

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true); setError(null);
    try {
      const next = await dashboardApi.config(guildId, signal);
      if (signal?.aborted) return;
      setData(next); setError(null);
      if (next.guild.canManageAccess) {
        const access = await dashboardApi.access(guildId, signal);
        if (signal?.aborted) return;
        setAccessMap({ users: Array.isArray(access.users) ? access.users.map(String) : [], roles: Array.isArray(access.roles) ? access.roles.map(String) : [] });
      }
    }
    catch (cause) {
      if (signal?.aborted || (cause instanceof DOMException && cause.name === 'AbortError')) return;
      const apiError = cause instanceof DashboardApiError ? cause : new DashboardApiError(500, 'LOAD_FAILED', 'Falha ao carregar.');
      if (apiError.status === 401) { window.location.href = `/api/dashboard-login?returnTo=${encodeURIComponent(location.pathname)}`; return; }
      // Vendedor e VIP não veem a configuração, só o que é deles; quem não é recebe a recusa do bot ali mesmo.
      const page = location.pathname.split('/')[3] ?? '';
      if (apiError.code === 'ACCESS_DENIED' && Object.keys(memberPages).includes(page)) { setMemberPage(page as MemberPage); return; }
      if (apiError.status === 403) { navigate('/dashboard', { replace: true }); return; }
      setError(apiError);
    } finally { if (!signal?.aborted) setLoading(false); }
  }, [guildId, navigate, location.pathname]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
    // Reload only when the guild changes - not when `load`'s identity churns.
    // react-router's `navigate` gets a new identity on each navigation, which
    // would otherwise refetch the config on every section change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId]);

  // Soft-migrate old hash deep-links (/dashboard/:id#security) once on mount.
  useEffect(() => {
    const target = dashboardSections.find(({ id }) => location.hash === `#${id}`);
    if (target) navigate(target.id, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveMap = useCallback(async (column: 'channels' | 'roles' | 'toggles' | 'settings', changes: Record<string, unknown>) => {
    const { set, remove } = configDiff((data?.config[column] ?? {}) as Record<string, unknown>, changes);
    await dashboardApi.patch(guildId, column, set, remove);
    setData((prev) => (prev ? applyConfigChanges(prev, column, changes) : prev));
  }, [guildId, data]);

  const saveModules = useCallback(async (wanted: string[], reason: string) => {
    // O servidor devolve a lista final: ligar Vendas também liga Tickets.
    const { disabled } = await dashboardApi.updateModules(guildId, wanted, reason);
    setData((prev) => (prev ? mergeConfigColumn(prev, 'disabled_modules', disabled) : prev));
  }, [guildId]);

  const mutateCollection = useCallback(async (collection: string, method: 'POST' | 'PATCH' | 'DELETE', payload: Record<string, unknown>, resourceId?: string) => {
    const res = await dashboardApi.collection(guildId, collection, method, payload, resourceId) as { item?: Record<string, unknown> };
    const key = collectionKeyFor(collection);
    if (key) setData((prev) => (prev ? { ...prev, collections: applyCollectionMutation(prev.collections, key, method, res.item, resourceId) } : prev));
  }, [guildId]);

  const runAction = useCallback(async (kind: string, payload: Record<string, string> = {}, onProgress?: (result: string) => void) => {
    const { id } = await dashboardApi.createAction(guildId, kind, payload);
    const { status, result } = await waitForBot(() => dashboardApi.action(guildId, id), 250, onProgress);
    if (status === 'failed') throw new Error(result ?? 'O bot não conseguiu concluir.');
    return result ?? 'Pronto.';
  }, [guildId]);

  const reload = useCallback(async () => setData(await dashboardApi.config(guildId)), [guildId]);

  const ctx = useMemo<DashboardContext | null>(() => {
    if (!data) return null;
    const roles: RoleOption[] = data.roles.map((item) => ({
      id: String(item.role_id ?? item.roleId ?? ''),
      name: String(item.name ?? item.role_name ?? 'Cargo'),
      color: typeof item.color === 'number' ? item.color : null,
    })).filter((item) => item.id);
    const channels = data.channels.map((item) => ({ id: String(item.channel_id ?? item.channelId ?? ''), name: String(item.name ?? item.channel_name ?? 'Canal'), type: String(item.type ?? ''), canSend: item.bot_can_send !== false })).filter((item) => item.id);
    const disabled = Array.isArray(data.config.disabled_modules) ? data.config.disabled_modules : [];
    const moduleOn = (module: string) => !disabled.includes(module);
    const configMap = (key: string) => (data.config[key] && typeof data.config[key] === 'object' ? data.config[key] as Record<string, unknown> : {});
    return { guildId, data, configMap, channels, roles, accessMap, setAccessMap, moduleOn, saveMap, saveModules, mutateCollection, runAction, reload };
  }, [guildId, data, accessMap, saveMap, saveModules, mutateCollection, runAction, reload]);

  if (loading) return <div className="bd-full-loading"><span /><p>Preparando configuração do servidor…</p></div>;
  const own = memberPage && memberPages[memberPage];
  if (own) return <div className="bd-picker-page">
    <header className="bd-picker-brand"><span><Bot /> BaseBot</span><Link to="/dashboard">Seus servidores</Link></header>
    <main className="bd-picker-content"><div className="bd-picker-heading"><p>{own.group}</p><h1>{own.title}</h1><span>{own.intro}</span></div>
      <own.Page runAction={runAction} /></main>
  </div>;
  if (error || !data || !ctx) return <div className="bd-full-error"><AlertTriangle /><h1>Configuração indisponível</h1><p>{error?.message ?? 'O servidor não retornou dados válidos.'}</p><button className="bd-button bd-button--quiet" onClick={() => void load()}><RefreshCw /> Tentar novamente</button></div>;

  return (
    <DashboardShell guild={{ id: data.guild.id, name: data.guild.name, icon: data.info.icon, online: data.info.online }} accessLevel={data.guild.accessLevel} moduleOn={ctx.moduleOn}>
      <Outlet context={ctx} />
    </DashboardShell>
  );
}
