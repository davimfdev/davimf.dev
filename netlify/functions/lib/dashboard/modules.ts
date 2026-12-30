import { botSql, type DashboardSql } from '../botDb';
import { writeAudit, type AuditEntry } from './audit';
import type { GuildAccess } from './types';

// Nomes de BotModule no bot. "Base" fica de fora: é o módulo do /setup e não desliga.
// Também é o estado de um servidor novo: tudo desligado (mesmo padrão da coluna no banco).
export const TOGGLEABLE_MODULES = ['Tickets', 'Sales', 'Facs', 'Integrations', 'Backup'];

export class ModulesError extends Error {
  constructor(public status: 403 | 422, public code: string) { super(code); }
}

type ModulesDeps = { sql: DashboardSql; audit: (entry: AuditEntry) => Promise<void> };

/** Grava quais módulos estão desligados no servidor. Só o suporte global pode; dono e delegado não. */
export async function updateDisabledModules(
  access: GuildAccess,
  disabled: unknown,
  deps: ModulesDeps = { sql: botSql, audit: (entry) => writeAudit(entry) },
): Promise<void> {
  if (access.accessLevel !== 'support') throw new ModulesError(403, 'MODULES_FORBIDDEN');
  if (!Array.isArray(disabled) || disabled.some((name) => !TOGGLEABLE_MODULES.includes(name))) {
    throw new ModulesError(422, 'INVALID_MODULES');
  }
  const after = [...new Set(disabled as string[])].sort();
  const rows = await deps.sql`SELECT disabled_modules FROM guild_config WHERE guild_id=${access.guildId}`;
  await deps.sql`INSERT INTO guild_config (guild_id, disabled_modules, updated_by, updated_at)
    VALUES (${access.guildId}, ${after}::jsonb, ${access.userId}, now())
    ON CONFLICT (guild_id) DO UPDATE SET disabled_modules=${after}::jsonb, updated_by=${access.userId}, updated_at=now()`;
  await deps.audit({
    actorUserId: access.userId, accessLevel: access.accessLevel, targetGuildId: access.guildId,
    method: 'PATCH', route: '/api/bot-config-modules', operation: 'update-modules', resourceType: 'disabled_modules',
    changeSummary: { before: rows[0]?.disabled_modules ?? TOGGLEABLE_MODULES, after }, result: 'success',
  });
}
