/** Pessoas, servidores e números inventados. Tudo que mora em banco entra aqui pelas tabelas de verdade. */
import { randomBytes, randomUUID } from 'node:crypto';

const DAY = 86_400_000;
export const GUILD = '900000000000000001';
export const SHOP = '900000000000000002';
export const BOT_ID = '800000000000000001';
export const SHOP_BOT = '800000000000000002';
export const SUPPORT = '100000000000000001';
const OWNER = '100000000000000002';
const AGENT = '100000000000000003';
const SELLER = '100000000000000004';
const VIP = '100000000000000005';

/** `as`: pode ser escolhida na tela de entrada. */
export const PEOPLE = [
  { id: SUPPORT, name: 'Davi', as: 'Suporte: todos os servidores, bots hospedados e assinaturas' },
  { id: OWNER, name: 'Ana', as: 'Dona dos servidores, com uma assinatura em Meus bots' },
  { id: AGENT, name: 'Caio', as: 'Atendente: só a central de tickets' },
  { id: SELLER, name: 'Duda', as: 'Vendedora: só as próprias chaves Pix' },
  { id: VIP, name: 'Bia', as: 'VIP: só a página do próprio VIP' },
  ...['Enzo', 'Fernanda', 'Gabriel', 'Helena', 'Igor', 'Júlia', 'Kaique', 'Lara', 'Murilo', 'Nina', 'Otávio', 'Paula', 'Rafa', 'Sofia', 'Téo']
    .map((name, i) => ({ id: String(100000000000000006n + BigInt(i)), name })),
];
export const personOf = (id) => ({ id, name: PEOPLE.find((person) => person.id === id)?.name ?? 'Alguém' });

const id = (group, n) => String(BigInt(group) * 10n ** 17n + BigInt(n));
export const ROLES = [['Dona', 0xe67e22], ['Administrador', 0xe74c3c], ['Moderação', 0x3498db], ['Atendimento', 0x1abc9c], ['Vendas', 0x2ecc71], ['VIP Ouro', 0xf1c40f], ['VIP Prata', 0x95a5a6],
  ['Líder', 0x9b59b6], ['Gerente', 0x8e44ad], ['Elite', 0x71368a], ['Recrutador', 0x11806a], ['Membro', 0], ['Mutado', 0x607d8b], ['Quarentena', 0x992d22], ['Notícias', 0x206694], ['Eventos', 0xad1457]]
  .map(([name, color], i) => ({ id: id(7, i + 1), name, color, position: 20 - i }));
export const roleId = (name) => ROLES.find((role) => role.name === name).id;

const LAYOUT = [
  ['INFORMAÇÕES', ['regras', 'avisos', 'boas-vindas', 'sorteios']], ['COMUNIDADE', ['geral', 'midia', 'sugestoes', 'destaques', 'aniversarios', '#Lounge', '#Jogando', '#Criar call']],
  ['ATENDIMENTO', ['abrir-ticket', 'avaliacoes', 'alertas-de-prazo']], ['LOJA', ['loja', 'vendas', 'orcamentos']], ['FACÇÃO', ['escalacoes', 'alinhamentos', 'hierarquia', 'farm', '#Reunião']],
  ['EQUIPE', ['logs', 'logs-moderacao', 'staff', 'incidentes']], ['VIPS', ['#Sala da Bia']],
];
export const CHANNELS = LAYOUT.flatMap(([name, children], c) => [{ id: id(6, (c + 1) * 100), name, type: 'CATEGORY', parent: null },
  ...children.map((child, i) => ({ id: id(6, (c + 1) * 100 + i + 1), name: child.replace('#', ''), type: child.startsWith('#') ? 'VOICE' : 'TEXT', parent: id(6, (c + 1) * 100) }))]);
export const channelId = (name) => CHANNELS.find((channel) => channel.name === name).id;

export const MEMBERS = PEOPLE.filter((person) => person.id !== SUPPORT);
const HELD = { [OWNER]: ['Dona', 'Líder'], [AGENT]: ['Atendimento'], [SELLER]: ['Vendas'], [VIP]: ['VIP Ouro', 'Membro'] };
export const memberRoles = (member) => (HELD[member] ?? ['Membro']).map(roleId);
const server = (guild, name, owner) => ({ id: guild, name, icon: null, owner, permissions: owner ? '8' : '0' });
export const guildsOf = (person) => (MEMBERS.some((member) => member.id === person)
  ? [server(GUILD, 'Cidade Aurora', person === OWNER), server(SHOP, 'Loja Aurora', person === OWNER), server('900000000000000003', 'Servidor de teste', person === OWNER)] : []);

const wave = (n, low, high) => Math.round(low + (high - low) * (0.5 + 0.35 * Math.sin(n / 3.1) + 0.15 * Math.sin(n * 1.7)));
export const daysAgo = (days) => new Date(Date.now() - days * DAY).toISOString();

export async function seedBot(sql) {
  const instance = randomUUID();
  await sql`INSERT INTO bot_instances (id, client_name, bot_user_id, bot_name, version, started_at) VALUES (${instance}, 'Cidade Aurora', ${BOT_ID}, 'Aurora', ${daysAgo(1)}, ${daysAgo(2)})`;
  const info = { icon: null, members: 1240, joinedAt: daysAgo(400), admin: true, ownerName: 'Ana', ownerAvatar: null, accessNames: { [SELLER]: 'Duda' } };
  await sql`INSERT INTO bot_guilds (guild_id, bot_instance_id, guild_name, owner_id, info) VALUES (${GUILD}, ${instance}, 'Cidade Aurora', ${OWNER}, ${info}::jsonb)`;
  for (const guild of [GUILD, SHOP]) {
    for (const [position, channel] of CHANNELS.entries()) {
      await sql`INSERT INTO guild_channels_snapshot (guild_id, channel_id, name, type, parent_id, position, bot_can_view, bot_can_send)
        VALUES (${guild}, ${channel.id}, ${channel.name}, ${channel.type}, ${channel.parent}, ${position}, true, ${channel.name !== 'alinhamentos'})`;
    }
    for (const role of ROLES) {
      await sql`INSERT INTO guild_roles_snapshot (guild_id, role_id, name, position, bot_can_assign, color) VALUES (${guild}, ${role.id}, ${role.name}, ${role.position}, ${role.position < 19}, ${role.color})`;
    }
  }

  const channels = { 'log-moderacao': channelId('logs-moderacao'), 'log-entradas': channelId('logs'), 'log-saidas': channelId('logs'), 'log-tickets': channelId('logs'), 'log-vendas': channelId('vendas'), 'log-loja': channelId('vendas'),
    'welcome:channel': channelId('boas-vindas'), 'ticket:feedback-channel': channelId('avaliacoes'), 'ticket:alert-channel': channelId('alertas-de-prazo'), 'suggest:channel': channelId('sugestoes'), 'birthday:channel': channelId('aniversarios'),
    'starboard:channel': channelId('destaques'), 'level-notify': channelId('geral'), 'event-channel': channelId('geral'), 'acoes-escalacoes': channelId('escalacoes'), 'acoes-alinhamentos': channelId('alinhamentos'), 'tempcall:lobby': channelId('Criar call') };
  const roles = { moderador: roleId('Moderação'), vendedor: roleId('Vendas'), mutado: roleId('Mutado'), quarentena: roleId('Quarentena'), membro: roleId('Membro'), lider: roleId('Líder'), 'gerente-geral': roleId('Gerente'), elite: roleId('Elite'), recrutador: roleId('Recrutador'), 'welcome:autorole': roleId('Membro') };
  const toggles = { 'level:enabled': true, 'eco:enabled': true, 'event:enabled': true, 'welcome:enabled': true, 'welcome:farewell-enabled': true, 'sec:automod': true, 'sec:automod-warn': true, 'sec:antiraid': true, 'sec:antinuke': true,
    'sec:links': true, 'sec:qr': true, 'sec:roles': true, 'sec:bots': true, 'ticket:ai': true, 'ticket:sales': true, 'report:weekly': true, 'fin-lavagem': true };
  const settings = { 'embed-color': '#E67E22', 'mod:escalation': '3=timeout:1h,5=tempban:7d,7=ban', 'sec:automod-mention-limit': '6', 'welcome:message': 'Oi, {user}! Bem-vindo à {server}.', 'eco:currency-name': 'Auroras', 'eco:daily': '250',
    'farm-items': 'Metal\nPlástico\nVidro', 'ticket:ai-limit': '300', 'backup:interval-hours': '24', 'backup:keep': '7', 'backup:keep-days': '30' };
  await sql`INSERT INTO guild_config (guild_id, channels, roles, toggles, settings, staff_role_ids, dashboard_access, disabled_modules)
    VALUES (${GUILD}, ${channels}::jsonb, ${roles}::jsonb, ${toggles}::jsonb, ${settings}::jsonb, ${[roleId('Atendimento')]}::jsonb, ${{ users: [], roles: [roleId('Administrador')] }}::jsonb, '[]'::jsonb)`;

  const staff = [roleId('Atendimento')];
  for (const [i, [key, name, emoji, description, first, resolve, auto]] of [['suporte', 'Suporte', '🛠️', 'Dúvidas e problemas', 30, 1440, true], ['vendas', 'Vendas', '🛒', 'Compras e orçamentos', 15, 720, false], ['denuncia', 'Denúncias', '🚨', 'Fale com a moderação', 60, 2880, false]].entries()) {
    await sql`INSERT INTO ticket_categories (id, guild_id, name, emoji, description, discord_category_id, staff_role_ids, position, first_response_minutes, resolution_minutes, auto_assign, form_questions)
      VALUES (${key}, ${GUILD}, ${name}, ${emoji}, ${description}, ${channelId('ATENDIMENTO')}, ${staff}::jsonb, ${i}, ${first}, ${resolve}, ${auto}, ${key === 'vendas' ? 'Qual produto?*\nJá é cliente?' : null})`;
  }
  for (const [i, [key, name]] of [['novo', 'Novo'], ['ativo', 'Em atendimento'], ['cliente', 'Aguardando cliente'], ['terceiro', 'Aguardando equipe']].entries()) await sql`INSERT INTO ticket_states (id, guild_id, name, position) VALUES (${key}, ${GUILD}, ${name}, ${i})`;
  for (const [key, name] of [['reembolso', 'Reembolso'], ['bug', 'Bug'], ['vip', 'VIP']]) await sql`INSERT INTO ticket_tags (id, guild_id, name) VALUES (${key}, ${GUILD}, ${name})`;
  for (const [key, title, body] of [['ola', 'Saudação', 'Oi! Sou da equipe da Cidade Aurora. Como posso ajudar?'], ['comprovante', 'Pedir comprovante', 'Pode mandar o comprovante do Pix, por favor?']]) await sql`INSERT INTO ticket_replies (id, guild_id, title, body) VALUES (${key}, ${GUILD}, ${title}, ${body})`;

  for (const [i, [key, name, role, minutes, xp]] of [['ouro', 'VIP Ouro', 'VIP Ouro', 43_200, 50], ['prata', 'VIP Prata', 'VIP Prata', 43_200, 20]].entries()) {
    await sql`INSERT INTO vip_plans (id, guild_id, name, discord_category_id, vip_role_id, xp_bonus_pct, eco_bonus_pct, default_duration_minutes, position) VALUES (${key}, ${GUILD}, ${name}, ${channelId('VIPS')}, ${roleId(role)}, ${xp}, ${xp}, ${minutes}, ${i})`;
  }
  for (const [n, [user, plan, granted, expires]] of [[VIP, 'ouro', 20, 10], [MEMBERS[6].id, 'prata', 28, 2], [MEMBERS[9].id, 'ouro', 5, 25], [MEMBERS[11].id, 'prata', 60, null]].entries()) {
    await sql`INSERT INTO vip_grants (id, guild_id, plan_id, user_id, call_channel_id, granted_at, expires_at, granted_by) VALUES (${`g${n}`}, ${GUILD}, ${plan}, ${user}, ${n ? null : channelId('Sala da Bia')}, ${daysAgo(granted)}, ${expires === null ? null : daysAgo(-expires)}, ${OWNER})`;
  }

  await sql`INSERT INTO self_role_panels (id, guild_id, title, description, style, channel_id) VALUES ('avisos', ${GUILD}, 'Quero ser avisado', 'Escolha o que você quer receber.', 'buttons', ${channelId('avisos')})`;
  for (const [i, name] of ['Notícias', 'Eventos'].entries()) await sql`INSERT INTO self_role_options (panel_id, role_id, label, position) VALUES ('avisos', ${roleId(name)}, ${name}, ${i})`;
  for (const [level, name] of [[10, 'Eventos'], [30, 'VIP Prata']]) await sql`INSERT INTO level_rewards (guild_id, level, role_id) VALUES (${GUILD}, ${level}, ${roleId(name)})`;
  await sql`INSERT INTO quiz_questions (id, guild_id, question, correct, wrong1, wrong2, wrong3) VALUES ('q1', ${GUILD}, 'Qual planeta é o maior do Sistema Solar?', 'Júpiter', 'Saturno', 'Terra', 'Netuno')`;
  await sql`INSERT INTO shop_items (guild_id, type, role_id, name, description, price, duration_s, created_at) VALUES (${GUILD}, 'ROLE_TEMP', ${roleId('Eventos')}, 'Cargo Eventos por 7 dias', 'Aparece na lista de eventos', 5000, 604800, ${Date.now()})`;
  for (const [key, name, category, min, max, money] of [['a1', 'Banco Central', 'GRANDE', 8, 15, 500_000], ['a2', 'Loja de conveniência', 'PEQUENA', 2, 5, 40_000]]) await sql`INSERT INTO fac_action_types (id, guild_id, name, category, min_contingent, max_contingent, dirty_money) VALUES (${key}, ${GUILD}, ${name}, ${category}, ${min}, ${max}, ${money})`;
  await sql`INSERT INTO verification_questions (id, guild_id, prompt) VALUES ('v1', ${GUILD}, 'Quem te convidou para o servidor?')`;

  let members = 1240;
  for (let ago = 1; ago <= 220; ago++) {
    const joins = wave(ago, 4, 22), leaves = wave(ago + 9, 1, 9);
    const hours = Array.from({ length: 24 }, (_, hour) => { const busy = Math.max(0, Math.sin(((hour - 9) / 15) * Math.PI)); return [Math.round(busy * wave(ago + hour, 20, 160)), Math.round(busy * wave(ago, 4, 14) * 1_200_000)]; });
    const messages = hours.reduce((sum, [value]) => sum + value, 0), voice = hours.reduce((sum, [, value]) => sum + value, 0);
    const texts = [['geral', 0.6], ['midia', 0.2], ['sugestoes', 0.1], ['loja', 0.1]].map(([name, share]) => [channelId(name), Math.round(messages * share), 0]);
    const voices = [['Lounge', 0.6], ['Jogando', 0.4]].map(([name, share]) => [channelId(name), 0, Math.round(voice * share)]);
    const invites = [{ source: 'invite', code: 'aurora', inviter: 'Ana', joins: Math.ceil(joins / 2), stayed: Math.ceil(joins / 3) }, { source: 'vanity', code: 'cidadeaurora', inviter: null, joins: Math.floor(joins / 3), stayed: Math.floor(joins / 4) }, { source: 'unknown', code: null, inviter: null, joins: 1, stayed: 1 }];
    await sql`INSERT INTO community_days (guild_id, day, members, joins, leaves, active, active_7, active_30, active_90, kept_7, kept_30, online_minutes, hours, channels, invites, modules)
      VALUES (${GUILD}, ((now() AT TIME ZONE 'America/Sao_Paulo')::date - ${ago}::int), ${members}, ${joins}, ${leaves}, ${wave(ago, 90, 210)}, ${wave(ago, 300, 420)}, ${wave(ago, 600, 760)}, 980, ${ago > 7 ? Math.round(joins * 0.7) : null}, ${ago > 30 ? Math.round(joins * 0.5) : null}, 1440,
        ${hours}::jsonb, ${[...texts, ...voices]}::jsonb, ${invites}::jsonb, ${{ Tickets: { opened: wave(ago, 1, 8) }, Sales: { approved: wave(ago, 0, 5), cents: wave(ago, 0, 40_000) }, Facs: { actions: wave(ago, 0, 4) } }}::jsonb)`;
    members -= joins - leaves;
  }
  const live = { members: 1240, ping: 42, calls: [{ id: channelId('Lounge'), name: 'Lounge', count: 3, people: ['Enzo', 'Júlia', 'Nina'] }, { id: channelId('Sala da Bia'), name: 'Sala da Bia', count: 2, people: ['Bia', 'Lara'] }],
    today: { joins: 7, leaves: 2, messages: 860, voiceMs: 32_400_000, active: 131 }, levels: [[1, 9, 410], [10, 19, 180], [20, 29, 60], [30, null, 14]], coins: 1_840_000, currency: 'Auroras', ticketsOpen: 5, vipNames: Object.fromEntries(MEMBERS.map((member) => [member.id, member.name])) };
  await sql`INSERT INTO community_live (guild_id, state) VALUES (${GUILD}, ${live}::jsonb)`;

  for (const [version, trigger, ago, warnings] of [[1, 'manual', 9, []], [2, 'scheduled', 2, ['O emoji :aurora: ficou sem a imagem.']], [3, 'scheduled', 1, []]]) {
    await sql`INSERT INTO guild_backups (id, guild_id, version, trigger, status, storage, size_bytes, counts, warnings, created_at, finished_at)
      VALUES (${randomUUID()}, ${GUILD}, ${version}, ${trigger}, 'ready', 'local', ${1_900_000 + version * 90_000}, ${{ role: 16, channel: CHANNELS.length, members: 1240 }}::jsonb, ${warnings}::jsonb, ${daysAgo(ago)}, ${daysAgo(ago)})`;
  }
  await sql`INSERT INTO guild_backup_restores (id, guild_id, backup_id, requested_by, status, total, steps, created_at, finished_at)
    SELECT ${randomUUID()}, ${GUILD}, id, ${OWNER}, 'partial', 3, ${[{ name: 'midia', op: 'create', status: 'ok', detail: null }, { name: 'Dona', op: 'update', status: 'skipped', detail: 'Está acima do cargo do bot.' }, { name: 'geral', op: 'update', status: 'ok', detail: null }]}::jsonb, ${daysAgo(5)}, ${daysAgo(5)}
      FROM guild_backups WHERE guild_id = ${GUILD} AND version = 1`;
}

const ACCEPTED = { version: 'demo', acceptedAt: new Date().toISOString(), termsHash: 'a', privacyHash: 'b', refundHash: 'c' };

/** A assinatura da Ana nasce pelo caminho do cliente: contrato, Pix, bot e servidor. O provedor de pagamento é falso. */
export async function seedSite(site, bot, load) {
  // Na demonstração todos os módulos estão à venda; em produção, Integrações, Backup e Automações nascem fora de venda.
  await site`UPDATE bot_plan_modules SET active = true`;
  await site`UPDATE bot_plan_settings SET trial_days = 7`;
  await site`INSERT INTO bot_plan_promotions (code, percent, cycles) VALUES ('AURORA10', 10, 3)`;

  const { FakeProvider } = await load('/netlify/functions/lib/bot-billing/__tests__/harness.ts');
  const { setPaymentProviderForTesting } = await load('/netlify/functions/lib/payments/providers/registry.ts');
  const { getPaymentService } = await load('/netlify/functions/lib/payments/application/PaymentService.ts');
  const provider = new FakeProvider();
  const createPix = provider.createPixPayment.bind(provider);
  const confirm = async (paymentId) => {
    const paid = { ...provider.payments.get(paymentId), status: 'PAID' };
    provider.payments.set(paymentId, paid);
    await getPaymentService().applyProviderResult(paymentId, paid);
  };
  provider.createPixPayment = async (input) => {
    const payment = await createPix(input);
    payment.display = { pixQrCode: 'DEMONSTRACAO-NAO-PAGUE' };
    setTimeout(() => void confirm(payment.providerPaymentId).catch((error) => console.error('Pix da demonstração:', error)), 12_000).unref(); // "o cliente pagou"
    return payment;
  };
  setPaymentProviderForTesting(provider);

  const contracts = await load('/netlify/functions/lib/bot-billing/contracts.ts');
  const provisioning = await load('/netlify/functions/lib/bot-billing/provisioning.ts');
  const contract = await contracts.createContract({ userId: OWNER, email: 'ana@example.com', modules: ['Sales', 'Backup'], interval: 'month', trial: false });
  const { order } = await contracts.checkout(contract.id, OWNER, { kind: 'period', modules: [], legalAcceptance: ACCEPTED });
  const payments = getPaymentService();
  const view = await payments.createPix({ order, product: await payments.requireProduct(contracts.PRODUCT_CODE), payer: { email: 'ana@example.com' } });
  await confirm(view.providerPaymentId);
  await provisioning.registerBot(contract.id, OWNER, `${SHOP_BOT}.demo.demo`);
  await provisioning.linkServer(contract.id, OWNER, OWNER, SHOP);

  const [hosted] = await bot`SELECT id FROM hosted_bots WHERE bot_user_id = ${SHOP_BOT}`;
  await bot`INSERT INTO bot_instances (id, client_name, bot_user_id, bot_name, version, started_at) VALUES (${hosted.id}, 'Loja Aurora', ${SHOP_BOT}, 'Aurora Loja', ${daysAgo(1)}, ${daysAgo(1)})`;
  await bot`INSERT INTO bot_guilds (guild_id, bot_instance_id, guild_name, owner_id, info) VALUES (${SHOP}, ${hosted.id}, 'Loja Aurora', ${OWNER}, ${{ members: 320, joinedAt: daysAgo(30), admin: true, ownerName: 'Ana' }}::jsonb)`;

  const { encryptToken } = await load('/netlify/functions/lib/dashboard/crypto.ts');
  await bot`INSERT INTO hosted_bots (id, bot_user_id, client_name, token_enc, enabled, activities) SELECT id, bot_user_id, client_name, ${encryptToken(`${BOT_ID}.demo.demo`, 'BOT_TOKENS_KEY')}, true, ${[{ type: 'watching', text: 'a Cidade Aurora', active: true, seconds: 30 }]}::jsonb
    FROM bot_instances WHERE bot_user_id = ${BOT_ID}`;

  const { SCOPES } = await load('/netlify/functions/lib/integrations/catalog.ts');
  const integration = `fivem${randomBytes(4).toString('hex')}`;
  await bot`INSERT INTO integrations (id, guild_id, name, scopes, allowed_role_ids, allowed_channel_ids, created_by) VALUES (${integration}, ${GUILD}, 'Servidor FiveM', ${Object.keys(SCOPES)}, ${[roleId('Membro')]}, ${[channelId('avisos')]}, ${OWNER})`;
  for (const [ago, operation, path, status] of [[1, 'members.get', '/members/100000000000000006', 200], [2, 'roles.add', '/members/100000000000000006/roles', 200], [3, 'messages.send', '/messages', 403]]) {
    await bot`INSERT INTO integration_requests (integration_id, key_id, operation, path, http_status, error_code, created_at, duration_ms) VALUES (${integration}, 'demo', ${operation}, ${path}, ${status}, ${status === 403 ? 'channel_not_allowed' : null}, ${daysAgo(ago)}, 180)`;
  }
}
