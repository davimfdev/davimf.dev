import type { DashboardSession } from './session';
import type { AccessLevel } from './types';

export type BotGuildSummary = { guildId: string; name: string; icon?: string; botPresent: boolean; lastSeenAt?: string };
type DiscordGuildSummary = { id: string; name: string; owner?: boolean; icon?: string };
export type VisibleGuild = {
  id: string;
  name: string;
  icon?: string;
  botPresent: boolean;
  lastSeenAt?: string;
  /** `seller`: só a página de Pix. */
  accessLevel: AccessLevel | 'seller';
};

export type GuildListDeps = {
  supportIds: ReadonlySet<string>;
  listBotGuilds: () => Promise<BotGuildSummary[]>;
  listDiscordGuilds: (accessToken: string) => Promise<DiscordGuildSummary[]>;
  listDirectDelegations: (userId: string) => Promise<string[]>;
  listRoleDelegations?: (session: DashboardSession, botGuilds: BotGuildSummary[]) => Promise<string[]>;
  /** Destes servidores, em quais a pessoa tem o cargo de vendedor. */
  listSellerGuilds?: (session: DashboardSession, guildIds: string[]) => Promise<string[]>;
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
  const seller = new Set(others.length ? await deps.listSellerGuilds?.(session, others) : []);
  return botGuilds.flatMap((guild) => {
    const discord = discordById.get(guild.guildId);
    const accessLevel = levelOf(guild.guildId) ?? (seller.has(guild.guildId) ? 'seller' : null);
    return accessLevel ? [{
      id: guild.guildId,
      name: discord?.name ?? guild.name,
      icon: discord?.icon ?? guild.icon,
      botPresent: true,
      lastSeenAt: guild.lastSeenAt,
      accessLevel,
    }] : [];
  });
}
