import type { DashboardSession } from './session';
import type { AccessLevel } from './types';

export type BotGuildSummary = { guildId: string; name: string; icon?: string; botPresent: boolean; lastSeenAt?: string };
type DiscordGuildSummary = { id: string; name: string; owner?: boolean; icon?: string };
export type MemberPage = 'pix' | 'my-vip' | 'helpdesk';
export type VisibleGuild = {
  id: string;
  name: string;
  icon?: string;
  botPresent: boolean;
  lastSeenAt?: string;
  /** `member`: só as páginas em `pages`. */
  accessLevel: AccessLevel | 'member';
  pages?: MemberPage[];
};

export type GuildListDeps = {
  supportIds: ReadonlySet<string>;
  listBotGuilds: () => Promise<BotGuildSummary[]>;
  listDiscordGuilds: (accessToken: string) => Promise<DiscordGuildSummary[]>;
  listDirectDelegations: (userId: string) => Promise<string[]>;
  listRoleDelegations?: (session: DashboardSession, botGuilds: BotGuildSummary[]) => Promise<string[]>;
  /** Destes servidores, em quais a pessoa tem o cargo de vendedor. */
  listSellerGuilds?: (session: DashboardSession, guildIds: string[]) => Promise<string[]>;
  /** Destes servidores, em quais a pessoa tem um cargo que atende tickets. */
  listAgentGuilds?: (session: DashboardSession, guildIds: string[]) => Promise<string[]>;
  /** Destes servidores, em quais a pessoa tem um VIP valendo. */
  listVipGuilds?: (userId: string, guildIds: string[]) => Promise<string[]>;
};

export async function getVisibleGuilds(session: DashboardSession, deps: GuildListDeps): Promise<VisibleGuild[]> {
  const botGuilds = (await deps.listBotGuilds()).filter((guild) => guild.botPresent);
  if (deps.supportIds.has(session.userId)) {
    return botGuilds.map((guild) => ({
      id: guild.guildId, name: guild.name, icon: guild.icon, botPresent: true, lastSeenAt: guild.lastSeenAt, accessLevel: 'support',
    }));
  }
  const [discordGuilds, directIds, roleIds] = await Promise.all([
    deps.listDiscordGuilds(session.accessToken),
    deps.listDirectDelegations(session.userId),
    deps.listRoleDelegations?.(session, botGuilds) ?? Promise.resolve([]),
  ]);
  const discordById = new Map(discordGuilds.map((guild) => [guild.id, guild]));
  const direct = new Set(directIds);
  const role = new Set(roleIds);
  const levelOf = (id: string) => (discordById.get(id)?.owner ? 'owner' : direct.has(id) || role.has(id) ? 'delegate' : null);
  const others = botGuilds.map((guild) => guild.guildId).filter((id) => discordById.has(id) && !levelOf(id));
  const [sellers = [], vips = [], agents = []] = others.length
    ? await Promise.all([deps.listSellerGuilds?.(session, others), deps.listVipGuilds?.(session.userId, others), deps.listAgentGuilds?.(session, others)]) : [];
  const pagesOf = (id: string): MemberPage[] => [...(sellers.includes(id) ? ['pix' as const] : []), ...(vips.includes(id) ? ['my-vip' as const] : []), ...(agents.includes(id) ? ['helpdesk' as const] : [])];
  return botGuilds.flatMap((guild) => {
    const discord = discordById.get(guild.guildId);
    const pages = pagesOf(guild.guildId);
    const accessLevel = levelOf(guild.guildId) ?? (pages.length ? 'member' : null);
    return accessLevel ? [{
      id: guild.guildId,
      name: discord?.name ?? guild.name,
      icon: discord?.icon ?? guild.icon,
      botPresent: true,
      lastSeenAt: guild.lastSeenAt,
      accessLevel,
      ...(accessLevel === 'member' && { pages }),
    }] : [];
  });
}
