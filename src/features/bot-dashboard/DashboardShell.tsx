import type { ReactNode } from 'react';
import { ArrowLeft, Bot, ChevronDown, Headphones, HelpCircle, LayoutDashboard, LogOut, Menu, X } from 'lucide-react';
import { useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { dashboardApi } from './api';
import { GuildIcon } from './GuildIcon';
import { dashboardSections } from './sections';
import { SelectField } from './SelectField';
import type { AccessLevel, DashboardGuild } from './types';
import './dashboard.css';

type Props = {
  children: ReactNode;
  guild: { id: string; name: string; icon: string | null; online: boolean };
  accessLevel: AccessLevel;
  moduleOn: (module: string) => boolean;
};

export function DashboardShell({ children, guild, accessLevel, moduleOn }: Props) {
  const [open, setOpen] = useState(false);
  const [guilds, setGuilds] = useState<DashboardGuild[] | null>(null);
  const [guildsFailed, setGuildsFailed] = useState(false);
  const navigate = useNavigate();
  const section = useLocation().pathname.split('/')[3] ?? '';
  const loadGuilds = () => {
    if (guilds) return;
    setGuildsFailed(false);
    dashboardApi.guilds().then(setGuilds, () => setGuildsFailed(true));
  };
  const sections = dashboardSections.filter((section) => (!section.module || moduleOn(section.module)) && (!section.supportOnly || accessLevel === 'support'));
  const groups = [...new Set(sections.map(({ group }) => group))];
  return (
    <div className="bd-shell">
      <nav className="bd-rail" aria-label="Navegação global do dashboard">
        <Link className="bd-rail-brand" to="/dashboard" aria-label="BaseBot"><Bot /></Link>
        <div className="bd-rail-actions">
          <Link to="/dashboard" aria-label="Servidores"><LayoutDashboard /></Link>
          <a href="mailto:davi@davimf.dev" aria-label="Ajuda"><HelpCircle /></a>
        </div>
        <button type="button" aria-label="Sair" onClick={() => { void fetch('/api/dashboard-logout', { method: 'POST', credentials: 'include' }).finally(() => { window.location.href = '/'; }); }}><LogOut /></button>
      </nav>

      <button className="bd-mobile-menu" type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        {open ? <X /> : <Menu />} <span>Menu do servidor</span>
      </button>

      <aside className={`bd-sidebar ${open ? 'is-open' : ''}`}>
        <Link className="bd-back" to="/dashboard"><ArrowLeft /> Todos os servidores</Link>
        <SelectField id="server-switch" label="Servidor atual" value={guild.id} placeholder={guild.name}
          options={(guilds ?? []).map(({ id, name }) => ({ value: id, label: name }))}
          emptyText={guilds ? 'Nada encontrado' : guildsFailed ? 'Não foi possível carregar. Feche e abra de novo.' : 'Carregando servidores…'}
          onOpen={loadGuilds}
          onChange={(id) => { if (id !== guild.id) navigate(`/dashboard/${id}/${guilds?.find((item) => item.id === id)?.accessLevel === 'seller' ? 'pix' : section}`); }}
          trigger={{ className: 'bd-server-switch', content: <>
            <span className="bd-server-mark"><GuildIcon id={guild.id} name={guild.name} icon={guild.icon} /></span>
            <span><small>Servidor atual</small><strong>{guild.name}</strong></span>
            <ChevronDown aria-hidden="true" />
          </> }} />
        {accessLevel === 'support' && (
          <div className="bd-support-note"><Headphones aria-hidden="true" /><span><strong>Modo suporte</strong>Alterações ficam vinculadas à sua conta.</span></div>
        )}
        <nav className="bd-section-nav" aria-label="Configurações do servidor">
          {groups.map((group) => <div key={group} role="group" aria-label={group}>
            <p aria-hidden="true">{group}</p>
            {sections.filter((section) => section.group === group).map(({ id, label, icon: Icon }) => (
              <NavLink key={id} to={id} className={({ isActive }) => (isActive ? 'is-active' : '')} onClick={() => setOpen(false)}>
                <Icon aria-hidden="true" />{label}
              </NavLink>
            ))}
          </div>)}
        </nav>
        <div className="bd-sidebar-health"><span className={guild.online ? 'is-good' : 'is-warning'} /><div><strong>{guild.online ? 'Bot online' : 'Bot sem sinal'}</strong><small>Sinal conferido ao abrir a página</small></div></div>
      </aside>

      <main className="bd-main">{children}</main>
    </div>
  );
}
