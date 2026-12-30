/** Do pagamento ao bot no servidor: o cliente cadastra o token, convida o bot e escolhe o servidor. */

import { writeAudit } from '../dashboard/audit';
import { discordUserGuilds } from '../dashboard/guildAccess';
import { readHostedBot } from '../dashboard/hostedBotManage';
import { defaults, saveHostedBot, type HostedDeps } from '../dashboard/hostedBots';
import { ConflictError, ForbiddenError } from '../payments/domain/errors';
import { paymentsSql } from '../payments/infrastructure/db';
import { billingBotSql, billingTx } from './db';
import { syncPending } from './entitlements';
import { LIVE, lockContract, logEvent, requireContract, type Contract } from './store';

const ADMINISTRATOR = 8n;
const deps = (): HostedDeps => ({ ...defaults, sql: billingBotSql, audit: (entry) => writeAudit(entry, billingBotSql) });

type Discord = { fetchImpl: typeof fetch; userGuilds: typeof discordUserGuilds };
const discord: Discord = { fetchImpl: defaults.fetchImpl, userGuilds: discordUserGuilds };

function requireLive(contract: Contract): void {
  if (!LIVE.includes(contract.status)) throw new ConflictError('O bot é liberado depois do pagamento.', 'CONTRACT_NOT_ACTIVE');
}

/** O token vai cifrado para `hosted_bots` e nunca volta em resposta, evento ou log. */
export async function registerBot(contractId: string, userId: string, token: unknown, io: Discord = discord) {
  const contract = await requireContract(contractId, userId);
  requireLive(contract);
  const saved = await saveHostedBot(userId, token, undefined, { ...deps(), fetchImpl: io.fetchImpl }, {
    authorize: async (botUserId) => {
      if (contract.botUserId && contract.botUserId !== botUserId) {
        throw new ConflictError('Esta assinatura já tem outro bot. Fale com o suporte para trocar.', 'BOT_ALREADY_SET');
      }
      const taken = await paymentsSql`
        SELECT 1 FROM bot_contracts WHERE bot_user_id = ${botUserId} AND user_id <> ${userId} AND status <> 'CANCELLED' LIMIT 1`;
      if (taken[0]) throw new ConflictError('Este bot já está em outra assinatura.', 'BOT_TAKEN');
    },
  });
  await billingTx(async (tx) => {
    const locked = await lockContract(tx, contractId, userId);
    if (locked.botUserId && locked.botUserId !== saved.botUserId) throw new ConflictError('Esta assinatura já tem outro bot.', 'BOT_ALREADY_SET');
    await tx`UPDATE bot_contracts SET bot_user_id = ${saved.botUserId}, updated_at = now() WHERE id = ${contractId}`;
    await logEvent(tx, contractId, userId, saved.created ? 'bot-added' : 'bot-token-replaced', { botUserId: saved.botUserId, enabled: saved.enabled });
  });
  return saved;
}

/** Servidores em que o bot está E que esta pessoa administra. O resto da lista do bot não é mostrado. */
export async function listServers(contractId: string, userId: string, accessToken: string, io: Discord = discord) {
  const contract = await requireContract(contractId, userId);
  if (!contract.botUserId) throw new ConflictError('Cadastre o bot antes de escolher o servidor.', 'BOT_MISSING');
  const [bot, mine] = await Promise.all([
    readHostedBot(contract.botUserId, { ...deps(), fetchImpl: io.fetchImpl }),
    io.userGuilds(accessToken),
  ]);
  const managed = new Set(mine.filter((guild) => guild.owner || (BigInt(guild.permissions ?? 0) & ADMINISTRATOR) !== 0n).map((guild) => guild.id));
  return {
    inviteUrl: bot.inviteUrl,
    servers: bot.guilds.filter((guild) => managed.has(guild.id)).map(({ id, name, icon, admin }) => ({ id, name, icon, admin })),
  };
}

export async function linkServer(contractId: string, userId: string, accessToken: string, guildId: string, io: Discord = discord): Promise<void> {
  requireLive(await requireContract(contractId, userId));
  const { servers } = await listServers(contractId, userId, accessToken, io);
  const server = servers.find((item) => item.id === guildId);
  if (!server) throw new ForbiddenError('Convide o bot e escolha um servidor que você administra.', 'GUILD_NOT_ALLOWED');

  await billingTx(async (tx) => {
    const contract = await lockContract(tx, contractId, userId);
    requireLive(contract);
    if (contract.guildId === guildId) return;
    if (contract.guildId) throw new ConflictError('Esta assinatura já tem servidor. Fale com o suporte para trocar.', 'GUILD_ALREADY_LINKED');
    const [other] = await tx`
      SELECT bool_or(status <> 'CANCELLED') AS live, bool_or(trial_used) AS trial FROM bot_contracts WHERE guild_id = ${guildId}`;
    if (other?.live === true) throw new ConflictError('Este servidor já tem uma assinatura.', 'GUILD_TAKEN');
    if (contract.status === 'TRIAL' && other?.trial === true) {
      throw new ConflictError('Este servidor já usou o teste grátis. Pague a assinatura para usar o bot nele.', 'TRIAL_USED');
    }
    // O índice único por servidor segura a corrida entre dois contratos.
    await tx`UPDATE bot_contracts SET guild_id = ${guildId}, guild_name = ${server.name}, sync_pending = true, updated_at = now() WHERE id = ${contractId}`;
    await logEvent(tx, contractId, userId, 'server-linked', { guildId });
  });
  await syncPending(guildId);
}

/** Situação dos bots para as telas. O banco do bot fora do ar não pode derrubar a tela financeira. */
export async function botStates(botUserIds: string[]): Promise<Map<string, { name: string; enabled: boolean; status: string | null; suspended: boolean }>> {
  if (botUserIds.length === 0) return new Map();
  try {
    const rows = await billingBotSql`
      SELECT bot_user_id, client_name, enabled, billing_suspended,
             CASE WHEN status_at > now() - interval '2 minutes' THEN status END AS status
        FROM hosted_bots WHERE bot_user_id = ANY(${botUserIds}::text[])`;
    return new Map(rows.map((row) => [String(row.bot_user_id), {
      name: String(row.client_name), enabled: row.enabled === true, suspended: row.billing_suspended === true,
      status: row.status ? String(row.status) : null,
    }]));
  } catch (error) {
    console.error('[bot-billing] situação dos bots indisponível:', (error as Error).message);
    return new Map();
  }
}
