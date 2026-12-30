import { botSql, type DashboardSql } from '../botDb';
import type { GuildAccess } from './types';

/** Lido direto do banco: a lista abre mesmo com o bot fora do ar. O conteúdo dos backups só o bot abre. */
export async function listBackups(access: GuildAccess, sql: DashboardSql = botSql) {
  const [backups, restores, owned] = await Promise.all([
    sql`SELECT id, version, trigger, status, storage, size_bytes, counts, warnings, error, created_at FROM guild_backups
      WHERE guild_id = ${access.guildId} AND status <> 'deleted' ORDER BY version DESC LIMIT 60`,
    sql`SELECT r.id, b.version, r.status, r.total, jsonb_array_length(r.steps) AS done,
        jsonb_path_query_array(r.steps, '$[*] ? (@.status != "ok" || @.detail != null)') AS steps, r.error, r.created_at
      FROM guild_backup_restores r JOIN guild_backups b ON b.id = r.backup_id
      WHERE r.guild_id = ${access.guildId} ORDER BY r.created_at DESC LIMIT 10`,
    // O suporte pode ser o dono do próprio servidor.
    access.accessLevel === 'support' ? sql`SELECT 1 FROM bot_guilds WHERE guild_id = ${access.guildId} AND owner_id = ${access.userId}` : [],
  ]);
  return {
    isOwner: access.accessLevel === 'owner' || owned.length > 0,
    backups: backups.map((row) => ({
      id: row.id, version: row.version, trigger: row.trigger, status: row.status, storage: row.storage,
      sizeBytes: row.size_bytes === null ? null : Number(row.size_bytes), counts: row.counts, warnings: row.warnings, error: row.error, createdAt: row.created_at,
    })),
    restores: restores.map((row) => ({
      id: row.id, version: row.version, status: row.status, total: row.total, done: Number(row.done), steps: row.steps, error: row.error, createdAt: row.created_at,
    })),
  };
}
