import { Overview } from '../Overview';
import { SupportPanel } from '../SupportPanel';
import { useDashboardContext } from '../dashboardContext';

export function OverviewSection() {
  const { guildId, data } = useDashboardContext();
  return (
    <>
      <Overview health={data.health} accessLevel={data.guild.accessLevel} />
      {data.guild.accessLevel === 'support' && <SupportPanel guildId={guildId} />}
    </>
  );
}
