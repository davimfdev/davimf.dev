import { botSql, type DashboardSql } from '../botDb';
import { writeAudit, type AuditEntry } from './audit';
import type { GuildAccess } from './types';

// Nomes de BotModule no bot. "Base" fica de fora: é o módulo do /setup e não desliga.
// Também é o estado de um servidor novo: tudo desligado (mesmo padrão da coluna no banco).
export const TOGGLEABLE_MODULES = ['Tickets', 'Sales', 'Facs', 'Integrations', 'Backup', 'Automation'];

/** O que cada módulo exige. O bot tem o mesmo mapa (GuildConfig.MODULE_REQUIRES) e o aplica mesmo se a lista vier errada. */
export const MODULE_REQUIRES: Record<string, string[]> = { Sales: ['Tickets'] };

/** Desligar um módulo desliga quem depende dele; deixar um ligado liga o que ele exige. */
export function resolveDisabled(before: string[], wanted: string[]): string[] {
  const off = new Set(wanted);
  for (const [module, requires] of Object.entries(MODULE_REQUIRES)) {
    if (requires.some((code) => off.has(code) && !before.includes(code))) off.add(module);
    if (!off.has(module)) requires.forEach((code) => off.delete(code));
  }
  return [...off].sort();
}

/** Os módulos que o bot trata como desligados: sem configuração, todos; o que um módulo ligado exige conta como ligado. */
export function disabledModulesOf(stored: unknown): string[] {
  if (!Array.isArray(stored)) return TOGGLEABLE_MODULES;
  const list = stored.map(String);
  return resolveDisabled(list, list);
}

export class ModulesError extends Error {
  constructor(public status: 403 | 409 | 422, public code: string) { super(code); }
}

type ModulesDeps = { sql: DashboardSql; audit: (entry: AuditEntry) => Promise<void> };

/** Grava quais módulos estão desligados no servidor. Só o suporte global pode; dono e delegado não. */
export async function updateDisabledModules(
  access: GuildAccess,
  disabled: unknown,
  reason: unknown,
  deps: ModulesDeps = { sql: botSql, audit: (entry) => writeAudit(entry) },
): Promise<string[]> {
  if (access.accessLevel !== 'support') throw new ModulesError(403, 'MODULES_FORBIDDEN');
  if (!Array.isArray(disabled) || disabled.some((name) => !TOGGLEABLE_MODULES.includes(name))) {
    throw new ModulesError(422, 'INVALID_MODULES');
  }
  if (typeof reason !== 'string' || reason.trim().length < 3 || reason.length > 300) throw new ModulesError(422, 'REASON_REQUIRED');
  const rows = await deps.sql`SELECT disabled_modules, subscription_status FROM guild_config WHERE guild_id=${access.guildId}`;
  // Com contrato, os módulos vêm da assinatura; liberar um a mais é feito no contrato, que registra e mantém a liberação.
  if (rows[0]?.subscription_status) throw new ModulesError(409, 'MODULES_BY_SUBSCRIPTION');
  const before = disabledModulesOf(rows[0]?.disabled_modules);
  const after = resolveDisabled(before, disabled as string[]);
  await deps.sql`INSERT INTO guild_config (guild_id, disabled_modules, updated_by, updated_at)
    VALUES (${access.guildId}, ${after}::jsonb, ${access.userId}, now())
    ON CONFLICT (guild_id) DO UPDATE SET disabled_modules=${after}::jsonb, updated_by=${access.userId}, updated_at=now()`;
  await deps.audit({
    actorUserId: access.userId, accessLevel: access.accessLevel, targetGuildId: access.guildId,
    method: 'PATCH', route: '/api/bot-config-modules', operation: 'update-modules', resourceType: 'disabled_modules',
    changeSummary: { before, after, reason: reason.trim() }, result: 'success',
  });
  return after;
}
