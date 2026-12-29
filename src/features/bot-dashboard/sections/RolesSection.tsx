import { Wand2 } from 'lucide-react';
import { AccessEditor } from '../AccessEditor';
import { dashboardApi } from '../api';
import { ActionButton } from '../BotActions';
import { ConfigCard } from '../ConfigCard';
import { useDashboardContext } from '../dashboardContext';
import { configFields } from './fields';

export function RolesSection() {
  const { guildId, data, roles, accessMap, setAccessMap } = useDashboardContext();
  return <>
    <section className="bd-editor" aria-label="Setup rápido de cargos">
      <header><div><h2>Setup rápido</h2><small>O bot cria no Discord os cargos que ainda não foram escolhidos aqui embaixo. Os que já existem não mudam.</small></div></header>
      <ActionButton kind="roles-quick-setup" icon={<Wand2 />} reload confirm="Criar no Discord os cargos que ainda faltam?">Criar cargos</ActionButton>
    </section>
    <ConfigCard title="Cargos operacionais" fields={configFields.rolesStaff} />
    <ConfigCard title="Hierarquia da facção" fields={configFields.rolesFaction} />
    <AccessEditor users={accessMap.users} roles={accessMap.roles} availableRoles={roles} canManage={data.guild.canManageAccess}
      onSave={async (access) => { await dashboardApi.updateAccess(guildId, access.users, access.roles); setAccessMap(access); }} />
  </>;
}
