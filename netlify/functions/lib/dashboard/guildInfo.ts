import type { SqlRow } from '../botDb';
import type { GuildAccess } from './types';

type Published = { icon?: string | null; members?: number; joinedAt?: string; admin?: boolean; ownerName?: string | null; ownerAvatar?: string | null; accessNames?: Record<string, string | null> };
type DashboardAccess = { users?: unknown; roles?: unknown };

const list = (value: unknown) => (Array.isArray(value) ? value.map(String) : []);

/** Ficha do servidor. Versão e cliente só vão para o suporte; quem tem acesso, só para quem gerencia acessos. */
export function buildGuildInfo(access: GuildAccess, bot: SqlRow, delegated: DashboardAccess, roles: SqlRow[]) {
  const info = (bot.info ?? {}) as Published;
  const roleNames = new Map(roles.map((row) => [String(row.role_id), String(row.name)]));
  return {
    icon: info.icon ?? null,
    online: Boolean(bot.online),
    lastSeenAt: bot.last_seen_at ?? null,
    ownerId: bot.owner_id ?? null,
    ownerName: info.ownerName ?? null,
    ownerAvatar: info.ownerAvatar ?? null,
    members: info.members ?? null,
    joinedAt: info.joinedAt ?? null,
    admin: info.admin ?? null,
    botName: bot.bot_name ?? null,
    botUserId: bot.bot_user_id ?? null,
    startedAt: bot.started_at ?? null,
    ...(access.accessLevel === 'support' && {
      build: {
        clientName: bot.client_name ?? null,
        version: bot.version ?? null,
        outdated: !bot.version || String(bot.version) < String(bot.latest_version),
      },
    }),
    ...(access.canManageAccess && {
      access: {
        users: list(delegated.users).map((id) => info.accessNames?.[id] ?? id),
        roles: list(delegated.roles).map((id) => roleNames.get(id) ?? id),
      },
    }),
  };
}
