import { CommunityHistory } from '../CommunityHistory';
import { CommunityNow } from '../CommunityNow';
import { ConfigCard } from '../ConfigCard';
import { Overview } from '../Overview';
import { SupportPanel } from '../SupportPanel';
import { useDashboardContext } from '../dashboardContext';
import { useCommunityLive } from '../useCommunityLive';
import { configFields } from './fields';

export function OverviewSection() {
  const { guildId, data } = useDashboardContext();
  const { live, link } = useCommunityLive(guildId);
  return (
    <>
      <Overview data={data} online={live?.online}>
        <CommunityNow live={live} link={link} />
        <CommunityHistory live={live} />
      </Overview>
      {data.guild.canManageAccess && <div className="bd-section bd-report"><ConfigCard title="Relatório semanal" fields={configFields.report} /></div>}
      {data.guild.accessLevel === 'support' && <SupportPanel guildId={guildId} />}
    </>
  );
}
