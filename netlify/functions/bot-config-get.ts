import type { Handler } from '@netlify/functions';
import { botSql } from './lib/botDb';
import { listCollection } from './lib/dashboard/collections';
import { requireGuildAccess } from './lib/dashboard/guildAccess';
import { buildGuildInfo } from './lib/dashboard/guildInfo';
import { disabledModulesOf } from './lib/dashboard/modules';
import { buildGuildHealth, type ChannelSnapshot, type RoleSnapshot } from './lib/dashboard/snapshots';

export const handler: Handler = async (event) => {
  if (event.httpMethod !== 'GET') return { statusCode: 405, body: 'Method Not Allowed' };
  const guildId = event.queryStringParameters?.guildId;
  const access = await requireGuildAccess(event, guildId);
  if (!access.ok) return { statusCode: access.status, body: JSON.stringify({ error: { code: access.code, message: 'Guild access denied.' } }) };
  const [configRows, botRows, channelRows, roleRows, ticketCategories, selfRoles, levelRewards, quiz, shopItems, actionTypes, vipPlans, verificationQuestions, ticketStates, ticketTags, ticketReplies] = await Promise.all([
    botSql`SELECT * FROM guild_config WHERE guild_id = ${access.guildId}`,
    botSql`SELECT g.guild_name, g.bot_present, g.last_seen_at, g.last_seen_at > now() - interval '3 minutes' AS online,
                  g.owner_id, g.info, i.client_name, i.bot_name, i.bot_user_id, i.version, i.started_at,
                  (SELECT max(version) FROM bot_instances) AS latest_version
             FROM bot_guilds g JOIN bot_instances i ON i.id = g.bot_instance_id WHERE g.guild_id = ${access.guildId}`,
    botSql`SELECT * FROM guild_channels_snapshot WHERE guild_id = ${access.guildId} ORDER BY position, name`,
    botSql`SELECT * FROM guild_roles_snapshot WHERE guild_id = ${access.guildId} ORDER BY position DESC, name`,
    listCollection('ticket-categories', access),
    listCollection('self-roles', access),
    listCollection('level-rewards', access),
    listCollection('quiz', access),
    listCollection('shop-items', access),
    listCollection('action-types', access),
    listCollection('vip-plans', access),
    listCollection('verification-questions', access),
    listCollection('ticket-states', access),
    listCollection('ticket-tags', access),
    listCollection('ticket-replies', access),
  ]);
  const rawConfig = configRows[0] ?? { guild_id: access.guildId, channels: {}, roles: {}, toggles: {}, settings: {}, dashboard_access: {} };
  const bot = botRows[0] ?? {};
  const channels: ChannelSnapshot[] = channelRows.map((row) => ({
    channelId: String(row.channel_id), type: String(row.type),
    botCanView: Boolean(row.bot_can_view), botCanSend: Boolean(row.bot_can_send),
  }));
  const roles: RoleSnapshot[] = roleRows.map((row) => ({ roleId: String(row.role_id), botCanAssign: Boolean(row.bot_can_assign) }));
  const channelMap = (rawConfig.channels ?? {}) as Record<string, unknown>;
  const configuredSendingChannelIds = [rawConfig.log_channel_id, rawConfig.ticket_log_channel_id, ...Object.values(channelMap)]
    .filter((value): value is string => typeof value === 'string' && value.length > 0);
  const lastSeenAt = bot.last_seen_at ? new Date(String(bot.last_seen_at)) : new Date(0);
  const config: Record<string, unknown> = { ...rawConfig, disabled_modules: disabledModulesOf(rawConfig.disabled_modules) };
  if (!access.canManageAccess) {
    delete config.dashboard_access;
    config.current_user_access = { level: 'delegate', via: access.accessVia };
  }
  const health = buildGuildHealth({
    botPresent: Boolean(bot.bot_present), lastSeenAt, lastConfigReadAt: null,
    channels, roles, configuredSendingChannelIds,
  });
  return {
    statusCode: 200,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      guild: { id: access.guildId, name: String(bot.guild_name ?? access.guildId), accessLevel: access.accessLevel, canManageAccess: access.canManageAccess },
      info: buildGuildInfo(access, bot, rawConfig.dashboard_access ?? {}, roleRows),
      config,
      channels: channelRows,
      roles: roleRows,
      health,
      collections: { ticketCategories, selfRoles, levelRewards, quiz, shopItems, actionTypes, vipPlans, verificationQuestions, ticketStates, ticketTags, ticketReplies },
    }),
  };
};
