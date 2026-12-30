/**
 * Leva o contrato para o banco do bot: módulos ligados, situação do servidor e parada do bot.
 *
 * É outro banco, então não há transação única: a mudança do contrato grava `sync_pending`, e o job repete esta
 * gravação (idempotente, sempre calculada do estado atual) até dar certo.
 */

import { paymentsSql, str } from '../payments/infrastructure/db';
import { billingBotSql } from './db';
import { LIVE, loadCatalog, withModules, type Contract } from './store';
import { withRequirements } from './pricing';

/** O que o contrato libera agora: módulos pagos ainda não removidos, mais as liberações do suporte. */
function entitled(contract: Contract, now = Date.now()): string[] {
  return [
    ...contract.modules.filter((item) => !item.removeAt || Date.parse(item.removeAt) > now).map((item) => item.module),
    ...contract.granted,
  ];
}

/** Recalcula o servidor a partir do contrato vivo ou, sem um, do último cancelado. Lança se o banco do bot falhar. */
export async function syncGuild(guildId: string): Promise<void> {
  const [contract] = await withModules(await paymentsSql`
    SELECT * FROM bot_contracts WHERE guild_id = ${guildId}
     ORDER BY (status = 'CANCELLED'), updated_at DESC LIMIT 1`);
  if (!contract) {
    // Desvinculado pelo suporte: volta ao controle manual com os módulos como estão.
    await billingBotSql`UPDATE guild_config SET subscription_status = NULL, updated_at = now() WHERE guild_id = ${guildId}`;
    return;
  }

  const catalog = await loadCatalog();
  const on = withRequirements(entitled(contract), catalog);
  const status = LIVE.includes(contract.status) ? 'active' : 'suspended';
  const sold = catalog.filter((module) => !module.required).map((module) => module.code);
  const [current] = await billingBotSql`SELECT disabled_modules FROM guild_config WHERE guild_id = ${guildId}`;
  const unknown = Array.isArray(current?.disabled_modules)
    ? current.disabled_modules.map(String).filter((code) => !sold.includes(code)) : [];
  const disabled = [...unknown, ...sold.filter((code) => !on.includes(code))].sort();

  await billingBotSql`
    INSERT INTO guild_config (guild_id, disabled_modules, subscription_status, updated_by, updated_at)
    VALUES (${guildId}, ${disabled}::jsonb, ${status}, 'billing', now())
    ON CONFLICT (guild_id) DO UPDATE SET disabled_modules = EXCLUDED.disabled_modules,
      subscription_status = EXCLUDED.subscription_status, updated_by = 'billing', updated_at = now()`;

  if (!contract.botUserId) return;
  // Só para o processo do bot se nenhum outro servidor dele ainda tiver direito a atendimento.
  await billingBotSql`
    UPDATE hosted_bots b SET billing_suspended = ${status === 'suspended'} AND NOT EXISTS (
      SELECT 1 FROM bot_guilds g LEFT JOIN guild_config c ON c.guild_id = g.guild_id
       WHERE g.bot_instance_id = b.id AND g.bot_present AND g.guild_id <> ${guildId}
         AND c.subscription_status IS DISTINCT FROM 'suspended')
     WHERE b.bot_user_id = ${contract.botUserId}`;
}

/** Tenta agora e, se falhar, deixa para o job. Nunca lança: quem chama acabou de confirmar um pagamento. */
export async function syncPending(guildId?: string | null): Promise<void> {
  const rows = guildId
    ? [{ guild_id: guildId }]
    : await paymentsSql`SELECT DISTINCT guild_id FROM bot_contracts WHERE sync_pending AND guild_id IS NOT NULL`;
  for (const row of rows) {
    const id = str(row.guild_id);
    try {
      const [mark] = await paymentsSql`SELECT max(updated_at)::text AS at FROM bot_contracts WHERE guild_id = ${id}`;
      await syncGuild(id);
      // Uma mudança feita durante a gravação continua pendente.
      await paymentsSql`UPDATE bot_contracts SET sync_pending = false
                         WHERE guild_id = ${id} AND updated_at <= ${str(mark.at)}::timestamptz`;
    } catch (error) {
      console.error(`[bot-billing] servidor ${id} não sincronizado; o job tenta de novo:`, (error as Error).message);
    }
  }
}

/** Bot que o cliente cadastrou ao assinar só atende servidores com contrato. Bots anteriores não entram aqui. */
export async function blockUncontractedGuilds(): Promise<void> {
  await billingBotSql`
    INSERT INTO guild_config (guild_id, subscription_status, updated_by, updated_at)
    SELECT g.guild_id, 'suspended', 'billing', now()
      FROM bot_guilds g JOIN hosted_bots b ON b.id = g.bot_instance_id
     WHERE b.billing_managed AND g.bot_present
    ON CONFLICT (guild_id) DO UPDATE SET subscription_status = 'suspended', updated_at = now()
     WHERE guild_config.subscription_status IS NULL`;
}
