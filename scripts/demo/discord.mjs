import { GUILD, MEMBERS, PEOPLE, SHOP, SHOP_BOT, BOT_ID, guildsOf, memberRoles } from './seed.mjs';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const bots = {
  [BOT_ID]: { id: BOT_ID, name: 'Aurora', servers: [{ id: GUILD, name: 'Cidade Aurora' }] },
  [SHOP_BOT]: { id: SHOP_BOT, name: 'Aurora Loja', servers: [{ id: SHOP, name: 'Loja Aurora' }] },
};

/** Todo fetch da API passa aqui: só o Discord tem resposta, e ela é inventada. O resto falha em vez de sair da máquina. */
export async function discordFetch(input, init = {}) {
  const url = new URL(typeof input === 'string' ? input : input.url ?? input);
  if (url.hostname !== 'discord.com') throw new Error(`Demonstração: ${url.hostname} não é chamado.`);
  const [kind, token = ''] = (new Headers(init.headers ?? input.headers).get('authorization') ?? '').split(' ');
  const path = url.pathname.replace(/^\/api(\/v\d+)?/, '');
  if (kind === 'Bot') {
    // O token de mentira é "<id do bot>.demo.demo"; um desconhecido vira um bot novo, já na Loja Aurora.
    const id = token.split('.')[0];
    const bot = bots[id] ?? { id: /^\d{17,20}$/.test(id) ? id : '800000000000000099', name: 'Bot de teste', servers: [{ id: '900000000000000003', name: 'Servidor de teste' }] };
    if (path === '/users/@me/guilds') return json(bot.servers.map((server) => ({ ...server, icon: null, permissions: '8', approximate_member_count: 1240 })));
    if (path === '/applications/@me') return json({ id: bot.id, name: bot.name, flags: (1 << 15) | (1 << 19), description: 'Bot da demonstração', tags: [], bot_public: false, bot: { id: bot.id, username: bot.name } });
    return json({ id: bot.id, username: bot.name, avatar: null, banner: null });
  }
  const person = PEOPLE.find(({ id }) => id === token);
  if (!person) return json({ message: '401: Unauthorized' }, 401);
  if (path === '/users/@me') return json({ id: person.id, username: person.name.toLowerCase(), global_name: person.name, avatar: null });
  if (path === '/users/@me/guilds') return json(guildsOf(person.id));
  if (path.endsWith('/member')) return MEMBERS.some(({ id }) => id === person.id) ? json({ roles: memberRoles(person.id) }) : json({ message: 'Unknown Member' }, 404);
  return json({ message: `Demonstração: ${path}` }, 404);
}
