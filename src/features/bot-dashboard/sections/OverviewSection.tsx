import { Overview } from '../Overview';
import { SupportPanel } from '../SupportPanel';
import { useDashboardContext } from '../dashboardContext';

export function OverviewSection() {
  const { guildId, data } = useDashboardContext();
  return (
    <>
      <Overview data={data} />
      {data.guild.accessLevel === 'support' && <SupportPanel guildId={guildId} />}
    </>
  );
}
