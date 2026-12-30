import type { Handler } from '@netlify/functions';
import { botSql } from './lib/botDb';
import { allowedOrigin } from './lib/cors';
import { configuredSupportIds, discordMemberRoles } from './lib/dashboard/guildAccess';
import { getVisibleGuilds } from './lib/dashboard/guilds';
import { requireDashboardSession } from './lib/dashboard/session';

/** GET lista os servidores; POST pede a cada bot deles que se sincronize agora. */
export const handler: Handler = async (event) => {
  if (!['GET', 'POST'].includes(event.httpMethod)) return { statusCode: 405, body: 'Method Not Allowed' };
  if (event.httpMethod === 'POST' && !allowedOrigin(event)) return { statusCode: 403, body: JSON.stringify({ error: { code: 'BAD_ORIGIN', message: 'Origin not allowed.' } }) };
  const session = await requireDashboardSession(event);
  if (!session.ok) return { statusCode: 401, body: JSON.stringify({ error: { code: session.code, message: 'Unauthorized' } }) };
  // Vendas e tickets perguntam pelos mesmos servidores; o Discord limita quantas vezes dá para perguntar.
  const asked = new Map<string, Promise<string[]>>();
  const memberRoles = (token: string, guildId: string) => {
    if (!asked.has(guildId)) asked.set(guildId, discordMemberRoles(token, guildId));
    return asked.get(guildId)!;
  };
  const guilds = await getVisibleGuilds(session.session, {
    supportIds: configuredSupportIds(),
    listBotGuilds: async () => (await botSql`
      SELECT guild_id, guild_name, bot_present, last_seen_at, info->>'icon' AS icon
        FROM bot_guilds WHERE bot_present = true ORDER BY guild_name ASC`).map((row) => ({
      guildId: String(row.guild_id), name: String(row.guild_name ?? row.guild_id), icon: row.icon ? String(row.icon) : undefined,
      botPresent: Boolean(row.bot_present), lastSeenAt: row.last_seen_at ? String(row.last_seen_at) : undefined,
    })),
    listDiscordGuilds: async (token) => {
      const response = await fetch('https://discord.com/api/users/@me/guilds', { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) throw new Error('Discord guilds fetch failed');
      return await response.json() as Array<{ id: string; name: string; owner?: boolean; icon?: string }>;
    },
    listDirectDelegations: async (userId) => (await botSql`
      SELECT guild_id FROM guild_config
       WHERE coalesce(dashboard_access->'users', '[]'::jsonb) @> ${[userId]}::jsonb`).map((row) => String(row.guild_id)),
    listRoleDelegations: async (current, botGuilds) => {
      if (!current.scopes.includes('guilds.members.read')) return [];
      const configured = await botSql`
        SELECT guild_id, dashboard_access->'roles' AS roles FROM guild_config
         WHERE jsonb_array_length(coalesce(dashboard_access->'roles', '[]'::jsonb)) > 0`;
      const allowedGuilds = new Set(botGuilds.map((guild) => guild.guildId));
      const matches = await Promise.all(configured.filter((row) => allowedGuilds.has(String(row.guild_id))).map(async (row) => {
        const held = await memberRoles(current.accessToken, String(row.guild_id));
        const delegated = Array.isArray(row.roles) ? row.roles.map(String) : [];
        return delegated.some((roleId) => held.includes(roleId)) ? String(row.guild_id) : null;
      }));
      return matches.filter((id): id is string => Boolean(id));
    },
    listSellerGuilds: async (current, guildIds) => {
      if (!current.scopes.includes('guilds.members.read')) return [];
      const configured = await botSql`
        SELECT guild_id, roles->>'vendedor' AS role FROM guild_config
         WHERE guild_id = ANY(${guildIds}) AND coalesce(roles->>'vendedor', '') <> ''
           AND NOT disabled_modules @> '["Sales"]'::jsonb`;
      const matches = await Promise.all(configured.map(async (row) =>
        (await memberRoles(current.accessToken, String(row.guild_id))).includes(String(row.role)) ? [String(row.guild_id)] : []));
      return matches.flat();
    },
    listAgentGuilds: async (current, guildIds) => {
      if (!current.scopes.includes('guilds.members.read')) return [];
      // Vendas exige Tickets: com ela ligada, o bot atende mesmo se a lista disser que Tickets está desligado.
      const configured = await botSql`
        SELECT c.guild_id, jsonb_agg(DISTINCT held.role) AS roles
          FROM ticket_categories c JOIN guild_config g ON g.guild_id = c.guild_id, jsonb_array_elements_text(c.staff_role_ids) AS held(role)
         WHERE c.guild_id = ANY(${guildIds}) AND NOT g.disabled_modules @> '["Tickets","Sales"]'::jsonb GROUP BY c.guild_id`;
      const matches = await Promise.all(configured.map(async (row) => {
        const held = await memberRoles(current.accessToken, String(row.guild_id));
        return (row.roles as string[]).some((role) => held.includes(role)) ? [String(row.guild_id)] : [];
      }));
      return matches.flat();
    },
    listVipGuilds: async (userId, guildIds) => {
      try {
        return (await botSql`
          SELECT guild_id FROM vip_grants
           WHERE user_id = ${userId} AND guild_id = ANY(${guildIds}) AND active AND (expires_at IS NULL OR expires_at > now())`)
          .map((row) => String(row.guild_id));
      } catch (error) { // sem os VIPs, os donos ainda precisam ver os servidores deles
        console.error('bot-guilds: VIP lookup failed', error);
        return [];
      }
    },
  });
  if (event.httpMethod === 'POST') {
    await botSql`
      UPDATE bot_instances SET sync_requested_at = now()
       WHERE id IN (SELECT bot_instance_id FROM bot_guilds WHERE guild_id = ANY(${guilds.filter((guild) => guild.accessLevel !== 'member').map((guild) => guild.id)}))`;
  }
  return { statusCode: 200, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(guilds) };
};
