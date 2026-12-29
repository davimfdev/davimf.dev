import type { SqlRow } from '../botDb';
import { decryptToken } from './crypto';
import { audit, defaults, discord, HostedBotError, type HostedDeps } from './hostedBots';

const ROUTE = '/api/bot-hosted-manage';
const ADMINISTRATOR = 8n;
const STATUSES = ['online', 'idle', 'dnd', 'invisible'];
const ACTIVITIES = ['custom', 'playing', 'watching', 'listening', 'competing'];

type DiscordGuild = { id: string; name: string; icon: string | null; permissions?: string; approximate_member_count?: number };
type DiscordApp = { id: string; description?: string; tags?: string[]; bot_public?: boolean };
type DiscordUser = { username: string; avatar: string | null; banner?: string | null };

const invalid = (message: string) => new HostedBotError(422, 'INVALID_VALUE', message);

async function findBot(botUserId: unknown, deps: HostedDeps): Promise<SqlRow & { token: string }> {
  if (typeof botUserId !== 'string') throw invalid('Pedido inválido.');
  const [bot] = await deps.sql`
    SELECT b.id, b.client_name, b.enabled, b.token_enc, b.presence_status, b.activities,
           b.status, b.status_detail, coalesce(b.status_at > now() - interval '2 minutes', false) AS status_fresh, i.version, i.started_at
      FROM hosted_bots b LEFT JOIN bot_instances i ON i.id = b.id WHERE b.bot_user_id = ${botUserId}`;
  if (!bot) throw new HostedBotError(404, 'BOT_NOT_FOUND', 'Bot não encontrado.');
  const { token_enc: encrypted, ...rest } = bot;
  try {
    return { ...rest, token: decryptToken(String(encrypted), 'BOT_TOKENS_KEY') };
  } catch {
    throw new HostedBotError(422, 'TOKEN_UNREADABLE', 'Não foi possível ler o token salvo. Cadastre o token deste bot de novo.');
  }
}

async function listGuilds(token: string, deps: HostedDeps): Promise<DiscordGuild[]> {
  const guilds: DiscordGuild[] = [];
  for (let after = '0'; ;) {
    const page = await (await discord(token, `/users/@me/guilds?with_counts=true&limit=200&after=${after}`, deps.fetchImpl)).json() as DiscordGuild[];
    guilds.push(...page);
    if (page.length < 200) return guilds;
    after = page[page.length - 1].id;
  }
}

/** Tudo vem do Discord na hora, então funciona também com o bot suspenso. Nunca devolve o token. */
export async function readHostedBot(botUserId: unknown, deps: HostedDeps = defaults) {
  const { token, ...bot } = await findBot(botUserId, deps);
  const [app, user, guilds, configured] = await Promise.all([
    discord(token, '/applications/@me', deps.fetchImpl).then((response) => response.json() as Promise<DiscordApp>),
    discord(token, '/users/@me', deps.fetchImpl).then((response) => response.json() as Promise<DiscordUser>),
    listGuilds(token, deps),
    deps.sql`SELECT guild_id FROM bot_guilds WHERE bot_instance_id = ${bot.id} AND bot_present`,
  ]);
  const ready = new Set(configured.map((row) => String(row.guild_id)));
  return {
    botUserId, clientName: bot.client_name, enabled: bot.enabled,
    status: bot.status, statusDetail: bot.status_detail, statusFresh: bot.status_fresh, version: bot.version, startedAt: bot.started_at,
    profile: { username: user.username, avatar: user.avatar, banner: user.banner ?? null, description: app.description ?? '', tags: app.tags ?? [] },
    presence: { status: bot.presence_status ?? 'online', activities: bot.activities },
    isPublic: app.bot_public !== false,
    inviteUrl: `https://discord.com/oauth2/authorize?client_id=${app.id}&scope=bot+applications.commands&permissions=${ADMINISTRATOR}`,
    guilds: guilds.map((guild) => ({
      id: guild.id, name: guild.name, icon: guild.icon, members: guild.approximate_member_count ?? null,
      admin: (BigInt(guild.permissions ?? 0) & ADMINISTRATOR) !== 0n, configurable: ready.has(guild.id),
    })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
  };
}

function text(value: unknown, label: string, min: number, max: number): string {
  const clean = typeof value === 'string' ? value.trim() : null;
  if (clean === null || clean.length < min || clean.length > max) throw invalid(`${label}: use de ${min} a ${max} caracteres.`);
  return clean;
}

/** null remove a imagem. */
function image(value: unknown, label: string): string | null {
  if (value === null) return null;
  if (typeof value !== 'string' || !/^data:image\/(png|jpeg|gif);base64,[A-Za-z0-9+/]+=*$/.test(value)) throw invalid(`${label}: envie um PNG, JPG ou GIF.`);
  return value;
}

/** Lista na ordem do carrossel. O bot usa só as ativas. */
function parseActivities(value: unknown) {
  if (!Array.isArray(value) || value.length > 20) throw invalid('Atividades: use no máximo 20.');
  return value.map((item: Record<string, unknown> | null) => {
    if (!ACTIVITIES.includes(String(item?.type)) || typeof item?.active !== 'boolean') throw invalid('Escolha uma das opções.');
    const seconds = Number(item.seconds);
    if (!Number.isInteger(seconds) || seconds < 15 || seconds > 86_400) throw invalid('Tempo: use de 15 segundos a 24 horas.');
    return { type: item.type, text: text(item.text, 'Atividade', 1, 128), active: item.active, seconds };
  });
}

/** Muda só os campos enviados. */
async function saveProfile(userId: string, botUserId: string, token: string, data: Record<string, unknown>, deps: HostedDeps) {
  const app: Record<string, unknown> = {};
  const user: Record<string, unknown> = {};
  if ('description' in data) app.description = text(data.description, 'Sobre mim', 0, 400);
  if ('tags' in data) {
    if (!Array.isArray(data.tags) || data.tags.length > 5) throw invalid('Tags: use no máximo 5.');
    app.tags = [...new Set(data.tags.map((tag) => text(tag, 'Tags', 1, 20)))];
  }
  if ('username' in data) user.username = text(data.username, 'Nome', 2, 32);
  if ('avatar' in data) user.avatar = image(data.avatar, 'Foto');
  if ('banner' in data) user.banner = image(data.banner, 'Banner');
  // A conta vai por último: é a que o Discord costuma recusar, e repetir o texto depois não gasta limite.
  for (const [path, body] of [['/applications/@me', app], ['/users/@me', user]] as const) {
    if (Object.keys(body).length === 0) continue;
    await discord(token, path, deps.fetchImpl, 'PATCH', body);
    await audit(deps, userId, 'POST', botUserId, 'edit-profile', { fields: Object.keys(body) }, ROUTE);
  }
}

export async function manageHostedBot(userId: string, input: Record<string, unknown>, deps: HostedDeps = defaults): Promise<void> {
  const bot = await findBot(input.botUserId, deps);
  const botUserId = String(input.botUserId);
  switch (input.action) {
    case 'profile':
      return saveProfile(userId, botUserId, bot.token, input, deps);
    case 'leave': {
      if (typeof input.guildId !== 'string' || !/^\d{17,20}$/.test(input.guildId)) throw invalid('Servidor inválido.');
      await discord(bot.token, `/users/@me/guilds/${input.guildId}`, deps.fetchImpl, 'DELETE');
      await deps.sql`UPDATE bot_guilds SET bot_present = false WHERE guild_id = ${input.guildId} AND bot_instance_id = ${bot.id}`;
      return audit(deps, userId, 'POST', botUserId, 'leave-guild', { guildId: input.guildId }, ROUTE);
    }
    case 'presence': {
      if (!STATUSES.includes(String(input.status))) throw invalid('Escolha uma das opções.');
      const activities = parseActivities(input.activities);
      await deps.sql`UPDATE hosted_bots SET presence_status = ${input.status}, activities = ${activities}::jsonb WHERE id = ${bot.id}`;
      return audit(deps, userId, 'POST', botUserId, 'edit-presence', { status: input.status, activities }, ROUTE);
    }
    case 'rename': {
      const clientName = text(input.clientName, 'Cliente', 1, 80);
      await deps.sql`UPDATE hosted_bots SET client_name = ${clientName} WHERE id = ${bot.id}`;
      await deps.sql`UPDATE bot_instances SET client_name = ${clientName} WHERE id = ${bot.id}`;
      return audit(deps, userId, 'POST', botUserId, 'rename-client', { clientName }, ROUTE);
    }
    case 'restart':
      if (!bot.enabled) throw invalid('O bot está suspenso. Ative-o na lista de bots.');
      await deps.sql`UPDATE hosted_bots SET restart_requested_at = now() WHERE id = ${bot.id}`;
      return audit(deps, userId, 'POST', botUserId, 'restart-bot', {}, ROUTE);
    default:
      throw invalid('Pedido inválido.');
  }
}
