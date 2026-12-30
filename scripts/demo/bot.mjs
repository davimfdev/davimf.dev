/** O bot de mentira: responde os pedidos de `dashboard_actions` com o formato do bot e guarda as mudanças em memória. */
import { randomBytes, randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHANNELS, MEMBERS, ROLES, channelId, memberRoles, personOf, roleId } from './seed.mjs';

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const hex = () => randomBytes(6).toString('hex');
const [ana, caio, duda, bia, ...others] = MEMBERS;
const refuse = (message) => { throw new Error(message); };
const cents = (text) => { const value = Math.round(Number(String(text).replace(/\./g, '').replace(',', '.')) * 100); return value > 0 ? value : refuse('Preço inválido. Use algo como 19,90.'); };
const day = (at) => new Date(at).toLocaleDateString('sv');

/** O que o editor de automações oferece: os mesmos nomes de Trigger, Field e ActionType no bot. */
function automationCatalog(products) {
  const item = (key, label) => ({ key, label, off: null });
  const plans = [{ value: 'ouro', label: 'VIP Ouro' }, { value: 'prata', label: 'VIP Prata' }], forms = [{ value: 'staff', label: 'Entrar na equipe' }];
  const options = { product: products.map((name) => ({ value: name, label: name })), category: [{ value: 'suporte', label: 'Suporte' }, { value: 'vendas', label: 'Vendas' }], plan: plans, form: forms };
  const trigger = (key, label, person, ...fields) => ({ ...item(key, label), person, fields, placeholders: key === 'schedule' ? ['server'] : [...new Set(['user', 'server', 'level', ...fields.filter((field) => field !== 'roles')])] });
  const field = (key, label, type, kind) => ({ ...item(key, label), type, kind, options: options[key] ?? [] });
  const param = (key, label, kind, max = 0, required = true, choices = []) => ({ ...item(key, label), kind, required, max, options: choices });
  const channel = param('channelId', 'Canal', 'channel'), role = param('roleId', 'Cargo', 'role'), text = param('text', 'Mensagem', 'textarea', 1500);
  const action = (key, label, person, ...params) => ({ ...item(key, label), person, params });
  return {
    triggers: [trigger('member_join', 'Alguém entra no servidor', true, 'level'), trigger('member_leave', 'Alguém sai do servidor', false, 'roles', 'level'), trigger('roles_change', 'Os cargos de alguém mudam', true, 'role_added', 'role_removed', 'roles', 'level'),
      trigger('level_change', 'Alguém muda de nível', true, 'level', 'previous_level', 'roles'), trigger('voice_join', 'Alguém entra em uma call', true, 'channel', 'roles', 'level'), trigger('voice_leave', 'Alguém sai de uma call', true, 'channel', 'roles', 'level'),
      trigger('payment', 'Um pagamento é confirmado', true, 'amount', 'product', 'roles', 'level'), trigger('ticket_open', 'Um ticket é aberto', true, 'category', 'roles', 'level'), trigger('ticket_close', 'Um ticket é fechado', true, 'category', 'roles', 'level'),
      trigger('vip_grant', 'Alguém recebe VIP', true, 'plan', 'roles', 'level'), trigger('vip_expire', 'O VIP de alguém vence', true, 'plan', 'roles', 'level'), trigger('form_answer', 'Alguém responde um formulário', true, 'form', 'answer', 'roles', 'level'), trigger('schedule', 'Em uma data e horário', false)],
    fields: [field('roles', 'Cargos da pessoa', 'list', 'roles'), field('level', 'Nível da pessoa', 'number', 'number'), field('previous_level', 'Nível anterior', 'number', 'number'), field('role_added', 'Cargo recebido', 'list', 'roles'), field('role_removed', 'Cargo perdido', 'list', 'roles'),
      field('channel', 'Call', 'list', 'voices'), field('amount', 'Valor pago (R$)', 'money', 'text'), field('product', 'Produto', 'list', 'multi'), field('category', 'Categoria do ticket', 'list', 'multi'), field('plan', 'Plano VIP', 'list', 'multi'), field('form', 'Formulário', 'list', 'multi'), field('answer', 'Texto das respostas', 'text', 'text')],
    actions: [action('send_message', 'Enviar mensagem em um canal', false, channel, text), action('notify_user', 'Avisar a pessoa por mensagem direta', true, text), action('notify_team', 'Avisar a equipe', false, param('roleId', 'Cargo que será mencionado', 'role'), channel, text),
      action('add_role', 'Dar um cargo', true, role), action('remove_role', 'Tirar um cargo', true, role), action('give_xp', 'Dar XP', true, param('amount', 'Quantidade de XP', 'number', 100_000)), action('give_coins', 'Dar moedas', true, param('amount', 'Quantidade de moedas', 'number', 10_000_000)),
      action('give_vip', 'Dar VIP', true, param('planId', 'Plano', 'select', 0, true, plans), param('days', 'Dias (vazio usa o prazo do plano)', 'number', 3650, false)), action('send_form', 'Publicar um formulário', false, param('formId', 'Formulário', 'select', 0, true, forms), channel),
      action('ticket_panel', 'Publicar o painel de tickets', false, channel), action('hierarchy_panel', 'Publicar a hierarquia da facção', false, channel), action('wait', 'Esperar antes da próxima ação', false, param('seconds', 'Por quanto tempo', 'duration', 30 * 86_400))],
  };
}

function newState() {
  const now = Date.now();
  const shop = (delivery, extra = {}) => ({ on: true, delivery, stock: null, keys: 0, hasContent: false, roleId: null, benefit: null, ...extra });
  const product = (name, priceCents, description, store, variants) => ({ id: hex(), name, description, priceCents, store, ...(variants && { variants }) });
  const categories = [
    { id: hex(), name: 'VIPs', products: [product('VIP Ouro', 2990, '30 dias, com call própria', shop('benefit', { benefit: { kind: 'vip', ref: 'ouro', days: 30, recurring: true } })), product('VIP Prata', 1490, '30 dias', shop('benefit', { benefit: { kind: 'vip', ref: 'prata', days: 30 } })),
      product('10 mil Auroras', 990, 'Moedas do servidor', shop('benefit', { benefit: { kind: 'coins', amount: 10_000 } }))] },
    { id: hex(), name: 'Carros', products: [product('Sultan RS', 4500, 'Escolha a cor', shop('manual'), [product('Azul', 4500, '', shop('manual', { stock: 3 })), product('Vermelho', 4900, 'Edição limitada', shop('manual', { stock: 1 }))])] },
    { id: hex(), name: 'Digitais', products: [product('Pack de roupas', 1990, 'Link na hora', shop('text', { hasContent: true })), product('Chave de acesso', 3500, 'Uma chave por compra', shop('keys', { keys: 12 })), product('Cargo Eventos', 500, 'Entra na lista de eventos', shop('role', { roleId: roleId('Eventos') }))] },
  ];
  const sold = categories.flatMap((category) => category.products);
  const orders = Array.from({ length: 34 }, (_, i) => {
    const item = sold[i % sold.length], buyer = personOf(others[(i * 4) % others.length].id), at = now - i * 19 * HOUR - 20 * MIN;
    const status = i === 0 ? 'pending' : i % 13 === 5 ? 'refunded' : i % 11 === 7 ? 'cancelled' : 'paid';
    const paid = status === 'paid' || status === 'refunded', feeCents = paid && i % 4 ? Math.round(item.priceCents * 0.01) : null, discountCents = i % 6 === 2 ? Math.round(item.priceCents / 10) : 0;
    const total = item.priceCents - discountCents, refundedCents = status === 'refunded' ? total : 0;
    return {
      id: hex(), items: [`1x ${item.name}`], cents: total, at, status, delivery: !paid ? '' : i === 3 ? 'failed' : item.store.delivery === 'manual' ? (i < 12 ? 'manual' : 'done') : 'done', refundedCents, disputed: i === 9, buyer, products: [item.name],
      seller: i % 3 ? 'Duda' : 'Ana', discountCents, coupon: discountCents ? 'AURORA10' : null, chargedCents: total, paidAt: paid ? at + 4 * MIN : null, gateway: i % 4 ? 'Mercado Pago' : 'Pix', feeCents, netCents: paid ? total - refundedCents - (feeCents ?? 0) : 0,
      byHand: item.store.delivery === 'manual', handedBy: null, nextTryAt: null, commission: paid && i % 3 ? { name: 'Duda', cents: Math.round(total * 0.1) } : null,
      canResend: paid, canCheck: status === 'pending', canRefund: status === 'paid', canRecord: status === 'paid',
      events: [{ at, text: 'Pedido criado', by: null }, ...(paid ? [{ at: at + 4 * MIN, text: 'Pagamento confirmado', by: null }] : []), ...(refundedCents ? [{ at: at + DAY, text: 'Dinheiro devolvido', by: 'Ana' }] : [])], done: '',
    };
  });
  const ticket = (n, client, categoryId, extra = {}) => ({
    id: `t${hex()}`.slice(1), categoryId, category: { suporte: 'Suporte', vendas: 'Vendas', denuncia: 'Denúncias' }[categoryId], emoji: { suporte: '🛠️', vendas: '🛒', denuncia: '🚨' }[categoryId], status: 'OPEN', client: personOf(client.id), agent: null, priority: 1,
    createdAt: now - n * MIN, firstResponseAt: null, state: 'novo', tags: [], channelId: channelId('abrir-ticket'), firstDueAt: now + (30 - n) * MIN, resolveDueAt: now + 20 * HOUR, lastAt: now - 3 * MIN, ...extra,
  });
  const caioInfo = personOf(caio.id);
  const tickets = [
    ticket(12, others[0], 'suporte'), ticket(48, others[3], 'vendas', { priority: 2 }), ticket(200, others[5], 'suporte', { state: 'ativo', agent: caioInfo, firstResponseAt: now - 190 * MIN, tags: ['bug'] }),
    ticket(900, others[7], 'vendas', { state: 'cliente', agent: caioInfo, firstResponseAt: now - 880 * MIN, tags: ['reembolso', 'vip'], priority: 3, resolveDueAt: now - 30 * MIN }), ticket(1500, others[2], 'denuncia', { state: 'terceiro', agent: personOf(ana.id), firstResponseAt: now - 1450 * MIN }),
  ];
  const closed = Array.from({ length: 23 }, (_, i) => ({ ...ticket(0, others[i % others.length], i % 2 ? 'suporte' : 'vendas'), id: hex(), status: 'CLOSED', agent: i % 3 ? caioInfo : personOf(ana.id), createdAt: now - (i + 1) * DAY - 3 * HOUR, firstResponseAt: now - (i + 1) * DAY - 2.8 * HOUR, closedAt: now - (i + 1) * DAY, rating: i % 4 ? 5 - (i % 3) : null, transcriptUrl: null }));
  const incident = (n, type, label, status, extra = {}) => ({ id: n, type, label, userId: others[n % others.length].id, channelId: channelId('geral'), rule: 'Link com sinais de golpe', evidence: 'dlscord[.]com/nitro', reason: 'O endereço imita o Discord.', action: 'Mensagem apagada.', blocked: true, hits: 1, status, caseNumber: null, appeal: null, reviewerId: null, note: null, reviewedAt: null, createdAt: now - n * 7 * HOUR, updatedAt: now - n * 7 * HOUR, ...extra });
  return {
    categories, orders, tickets, closed, seller: { ...personOf(duda.id), account: 'Mercado Pago' }, available: true, ai: 41,
    coupons: [{ code: 'AURORA10', value: '10%', uses: 4, maxUses: 50, expiresAt: now + 20 * DAY, seller: 'Duda' }, { code: 'BEMVINDO', value: 'R$ 5,00', uses: 11, maxUses: null, expiresAt: null, seller: null }],
    messages: Object.fromEntries(tickets.map((item) => [item.id, [{ id: hex(), event: true, at: item.createdAt, text: `Ticket aberto por ${item.client.name}` }, { id: hex(), author: item.client.name, client: true, at: item.createdAt + MIN, text: 'Oi! Comprei ontem e ainda não recebi. Podem ver?' }, ...(item.agent ? [{ id: hex(), author: item.agent.name, at: item.firstResponseAt, text: 'Oi! Já estou olhando o seu pedido.' }] : [])]])),
    profiles: {}, rates: { default: '5', [duda.id]: '10' }, payouts: {},
    pix: [{ ...personOf(ana.id), seller: true, keys: [{ id: '1', type: 'EMAIL', value: 'ana@example.com', name: 'Ana' }], mercadoPago: null }, { ...personOf(duda.id), seller: true, keys: [{ id: '2', type: 'PHONE', value: '+5511900000000', name: 'Duda' }], mercadoPago: 'LOJA_DUDA', service: 'mercadopago', maxInstallments: 12, card: 3, cardFee: '0' }],
    benefits: [['VIP Ouro', bia, 'active', 'renewal'], ['VIP Prata', others[2], 'active', 'grant'], ['VIP Prata', others[8], 'failed', 'grant'], ['10 mil Auroras', others[4], 'handled', 'grant'], ['VIP Ouro', others[5], 'revoked', 'upgrade']].map(([name, user, status, type], i) => ({
      id: i + 1, user: personOf(user.id), name, quantity: 1, status, type, order: hex(), cents: name === 'VIP Ouro' ? 2990 : 1490, expiresAt: status === 'active' ? now + (i + 2) * 5 * DAY : null, problem: status === 'failed' ? 'A pessoa não está mais no servidor.' : null, attention: status === 'failed', createdAt: now - i * 3 * DAY })),
    incidents: [incident(9, 'link', 'Link suspeito', 'pending', { hits: 3 }), incident(8, 'roles', 'Permissão perigosa em cargo', 'pending', { rule: 'Cargo ganhou Administrador', evidence: 'Gerente', reason: null, action: 'Só avisou a equipe.', blocked: false }), incident(7, 'spam', 'Canal-armadilha', 'contested', { rule: 'Escreveu no canal-armadilha', evidence: 'oi', appeal: 'Foi sem querer, sou novo aqui.' }),
      incident(6, 'image', 'Imagem imprópria', 'confirmed', { rule: 'Violência', evidence: null, reviewerId: ana.id, reviewedAt: now - 30 * HOUR }), incident(5, 'automod', 'AutoMod do Discord', 'handled', { rule: 'Palavra bloqueada' }), incident(4, 'raid', 'Invasão em massa', 'dismissed', { userId: null, rule: '12 entradas em 10 segundos', evidence: null, action: 'Verificação aumentada.' })],
    quarantined: [{ userId: others[7].id, incidentId: 7, roles: 2, createdAt: now - 2 * DAY, expiresAt: now + DAY }],
    vip: { plan: 'VIP Ouro', expiresAt: now + 10 * DAY, reveal: true, call: { name: 'Sala da Bia' }, role: { name: 'Bia', color: '#F1C40F', icon: '💎' }, access: [personOf(others[7].id)] },
    automations: [
      { id: randomUUID(), name: 'Boas-vindas do VIP', state: 'on', nextRunAt: null, lastRun: null, definition: { trigger: 'vip_grant', schedule: null, cooldownSeconds: 0, conditions: [{ field: 'plan', op: 'any', values: ['ouro'] }], actions: [{ type: 'send_message', params: { channelId: channelId('geral'), text: '{user} agora é VIP!' } }, { type: 'give_coins', params: { amount: '500' } }] } },
      { id: randomUUID(), name: 'Nível 10 ganha cargo', state: 'test', nextRunAt: null, lastRun: null, definition: { trigger: 'level_change', schedule: null, cooldownSeconds: 0, conditions: [{ field: 'level', op: 'gte', values: ['10'] }], actions: [{ type: 'add_role', params: { roleId: roleId('Eventos') } }] } },
    ],
    templates: [], run: null,
  };
}

const states = new Map();
const stateOf = (guild) => { if (!states.has(guild)) states.set(guild, newState()); return states.get(guild); };

const person = (member, i) => ({ id: member.id, name: member.name, username: member.name.toLowerCase(), left: false, bot: false, xp: 24_000 - i * 1100, level: 34 - i, money: 90_000 - i * 3900, callMs: (40 - i * 2) * HOUR, inCall: i % 6 === 2 });
const people = MEMBERS.map(person);
const pageOf = (rows, page, pageSize) => rows.slice(Number(page || 0) * pageSize, (Number(page || 0) + 1) * pageSize);
const matching = (query = '') => people.filter((row) => `${row.name} ${row.username} ${row.id}`.toLowerCase().includes(query.trim().toLowerCase()));
const list = ({ categories }) => categories.flatMap((category) => category.products.flatMap((item) => [item, ...(item.variants ?? [])]));

const catalog = (s) => ({ limit: 25, categories: s.categories, equipment: [{ key: 'pistola', name: 'Pistola' }, { key: 'colete', name: 'Colete' }] });
const store = (s) => ({ seller: s.seller, receivers: [{ ...personOf(ana.id), account: 'Pix' }, { ...personOf(duda.id), account: 'Mercado Pago' }], coupons: s.coupons, selling: list(s).filter((item) => item.store?.on).length });
const order = (s, id, done = '') => ({ ...(s.orders.find((item) => item.id === id) ?? refuse('Pedido não encontrado.')), done });
const paidIn = (s, days) => s.orders.filter((item) => item.paidAt && item.paidAt > Date.now() - Number(days || 3650) * DAY);
const sum = (rows, key) => rows.reduce((total, row) => total + (row[key] ?? 0), 0);
function report(s, days) {
  const paid = paidIn(s, days), grouped = (key, value) => Object.entries(paid.reduce((all, row) => { for (const name of [row[key]].flat()) all[name] = (all[name] ?? 0) + value(row); return all; }, {})).sort((a, b) => b[1] - a[1]);
  return { totalCents: sum(paid, 'chargedCents'), count: paid.length, averageCents: Math.round(sum(paid, 'chargedCents') / (paid.length || 1)), discountCents: sum(paid, 'discountCents'), feeCents: sum(paid, 'feeCents'), unknownFees: paid.filter((row) => row.feeCents === null).length,
    refundedCents: sum(paid, 'refundedCents'), netCents: sum(paid, 'netCents'), days: Array.from({ length: Number(days) || 30 }, (_, i) => day(Date.now() - i * DAY)).reverse().map((key) => ({ day: key, cents: sum(paid.filter((row) => day(row.paidAt) === key), 'chargedCents') })),
    sellers: grouped('seller', (row) => row.chargedCents).map(([name, value]) => ({ name, cents: value })), products: grouped('products', () => 1).map(([name, quantity]) => ({ name, quantity })) };
}
function customer(s, id) {
  const bought = s.orders.filter((item) => item.buyer.id === id && item.paidAt);
  return { ...personOf(id), purchases: bought.length, spentCents: sum(bought, 'chargedCents') - sum(bought, 'refundedCents'), lastAt: bought[0]?.at ?? null, contact: '', note: '', ...s.profiles[id] };
}
function commissions(s) {
  const mine = s.orders.filter((item) => item.commission), earnedCents = mine.reduce((total, row) => total + row.commission.cents, 0), paidCents = s.payouts[duda.id] ?? 0;
  const extra = Object.keys(s.rates).filter((id) => id !== 'default' && id !== duda.id).map((id) => ({ ...personOf(id), percent: s.rates[id], sales: 0, soldCents: 0, earnedCents: 0, paidCents: 0, owedCents: 0 }));
  return { percent: s.rates.default, sellers: [{ ...personOf(duda.id), percent: s.rates[duda.id] ?? null, sales: mine.length, soldCents: sum(mine, 'chargedCents'), earnedCents, paidCents, owedCents: earnedCents - paidCents }, ...extra] };
}
const benefits = (s) => ({ active: [...s.benefits.filter((item) => item.status === 'active').map((item) => ({ id: item.id, user: item.user, name: item.name, kind: 'vip', expiresAt: item.expiresAt, subscribed: item.type === 'renewal' })), { user: personOf(others[11].id), name: 'VIP Prata', kind: 'vip', expiresAt: null, granted: true }], history: s.benefits });
const benefit = (s, id, change) => { Object.assign(s.benefits.find((item) => String(item.id) === id) ?? refuse('Entrega não encontrada.'), change); return benefits(s); };
const pix = (s, user) => { const owner = user !== duda.id; return { owner, people: owner ? s.pix : s.pix.filter((item) => item.id === user) }; };
const account = (s, id, user, change) => { Object.assign(s.pix.find((item) => item.id === (id || user)) ?? refuse('Vendedor não encontrado.'), change); return pix(s, user); };

function board(s, user) {
  const agents = [personOf(ana.id), personOf(caio.id)];
  return { me: user, available: s.available, tickets: s.tickets, ai: { used: s.ai, limit: 300 }, categories: [['suporte', 'Suporte', '🛠️'], ['vendas', 'Vendas', '🛒'], ['denuncia', 'Denúncias', '🚨']].map(([id, name, emoji]) => ({ id, name, emoji, mine: true, agents })),
    states: [['novo', 'Novo'], ['ativo', 'Em atendimento'], ['cliente', 'Aguardando cliente'], ['terceiro', 'Aguardando equipe']].map(([id, name]) => ({ id, name })), tags: [['reembolso', 'Reembolso'], ['bug', 'Bug'], ['vip', 'VIP']].map(([id, name]) => ({ id, name })),
    replies: [{ id: 'ola', name: 'Saudação', body: 'Oi! Sou da equipe da Cidade Aurora. Como posso ajudar?' }, { id: 'comprovante', name: 'Pedir comprovante', body: 'Pode mandar o comprovante do Pix, por favor?' }] };
}
const ticketOf = (s, id) => s.tickets.find((item) => item.id === id) ?? refuse('Este ticket já foi fechado.');
const details = (s, id) => { const ticket = ticketOf(s, id); return { ticket, reason: 'Não recebi o que comprei', messages: s.messages[id], history: s.closed.filter((item) => item.client.id === ticket.client.id), purchases: s.orders.filter((item) => item.buyer.id === ticket.client.id).map((item) => ({ kind: 'order', id: item.id, status: item.status, cents: item.cents, at: item.at })) }; };

const text = (content) => ({ type: 'messages', waiting: null, names: Object.fromEntries(MEMBERS.map((member) => [member.id, member.name])), messages: [{ id: String(Date.now()), content: '', files: {}, public: false, components: [{ type: 17, id: 1, accent_color: 0xe67e22, components: [{ type: 10, id: 2, content }] }] }] });
const COMMANDS = [
  { name: 'ajuda', description: 'Mostra os comandos do bot.', quiet: true }, { name: 'perfil', description: 'Nível, moedas e tempo em call de alguém.', quiet: true, options: [{ type: 6, name: 'usuario', description: 'Quem' }] },
  { name: 'avisar', description: 'Avisa um membro.', quiet: true, options: [{ type: 6, name: 'usuario', description: 'Quem', required: true }, { type: 3, name: 'motivo', description: 'Por quê' }] },
  { name: 'canal', description: 'Canais', quiet: false, options: [{ type: 1, name: 'trancar', description: 'Tranca o canal.', options: [] }, { type: 1, name: 'destrancar', description: 'Destranca o canal.', options: [] }] },
  { name: 'sorteio', description: 'Começa um sorteio.', quiet: false, options: [{ type: 3, name: 'premio', description: 'O que será sorteado', required: true }, { type: 4, name: 'minutos', description: 'Duração', required: true, min_value: 1 }] },
];

const CHANGES = [
  { key: 'channel:1', kind: 'channel', op: 'create', name: 'parcerias', blocked: null, warnings: ['As mensagens antigas não voltam.'], fields: [] },
  { key: 'channel:2', kind: 'channel', op: 'update', name: 'geral', blocked: null, warnings: [], fields: [{ name: 'name', from: 'geral-novo', to: 'geral' }, { name: 'topic', from: null, to: 'Conversa livre' }] },
  { key: 'role:1', kind: 'role', op: 'update', name: 'Dona', blocked: 'Está acima do cargo do bot.', warnings: [], fields: [{ name: 'color', from: '#000000', to: '#E67E22' }] },
  { key: 'extra-channel:1', kind: 'channel', op: 'delete', name: 'teste-123', blocked: null, warnings: [], fields: [] },
];

function templatePlan(p) {
  const template = JSON.parse(p.template), choices = JSON.parse(p.choices || '{}');
  const step = (id, name, taken, detail) => ({ id, name, action: choices[id] === 'skip' ? 'SKIP' : taken ? 'REUSE' : 'CREATE', ...(taken && { targetId: taken.id, target: taken.name }), ...(detail && { detail }) });
  const found = (items, name) => items.find((item) => item.name.toLowerCase() === name.toLowerCase());
  const steps = [
    ...template.roles.map((role) => step(`role:${role.key}`, role.name, found(ROLES, role.name))),
    ...template.categories.flatMap((category) => [step(`category:${category.key}`, category.name, found(CHANNELS, category.name)), ...category.channels.map((channel) => step(`channel:${channel.key}`, channel.name, found(CHANNELS, channel.name)))]),
    ...(template.logs ? [step('logs:all', 'Canais de registro', null, '10')] : []),
    ...[...Object.keys(template.toggles).map((key) => `toggle:${key}`), ...Object.keys(template.settings).map((key) => `setting:${key}`)].map((id) => ({ id, name: id.slice(id.indexOf(':') + 1), action: p.overwrite === '1' ? 'REPLACE' : 'KEEP' })),
    ...template.selfRoles.map((panel) => step(`selfroles:${panel.title}`, panel.title)), ...template.levelRewards.map((reward) => step(`level:${reward.level}`, `Nível ${reward.level}`)), ...template.tickets.map((ticket) => step(`ticket:${ticket.name}`, ticket.name)), ...template.panels.map((panel) => step(`panel:${panel.kind}`, panel.kind)),
  ];
  return { template, steps, warnings: [], problems: [], seen: 'abc123' };
}
const complete = (t) => ({ logs: false, ...t, ...Object.fromEntries(['roles', 'categories', 'selfRoles', 'levelRewards', 'tickets', 'panels'].map((key) => [key, t[key] ?? []])), toggles: t.toggles ?? {}, settings: t.settings ?? {} });
function parseTemplate(json) {
  const raw = JSON.parse(json);
  if (raw.format !== 'basebot-template') refuse('Este arquivo não é um modelo do BaseBot.');
  const t = complete(raw), slots = (item) => ({ slots: [], permissions: [], hoist: false, ...item });
  return { ...t, roles: t.roles.map(slots), categories: t.categories.map((category) => ({ readOnly: false, write: [], ...category, channels: (category.channels ?? []).map((channel) => ({ type: 'text', slots: [], ...channel })) })), selfRoles: t.selfRoles.map((panel) => ({ style: 'buttons', unique: false, roles: [], ...panel })) };
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Um tratador por pedido. O que não está aqui só confirma: publica ou muda algo que só existiria no Discord. */
const handlers = (sql, builtins) => {
  const library = (s) => ({ limit: 20, templates: [...builtins, ...s.templates], ...(s.run && { run: s.run }) });
  const automations = (s) => ({ limit: 25, automations: s.automations, catalog: automationCatalog(list(s).map((item) => item.name)) });
  const simulate = (definition) => definition.actions.map((action) => ({ label: automationCatalog([]).actions.find((item) => item.key === action.type)?.label ?? action.type, ok: true, detail: 'Funcionaria agora.' }));
  return {
    commands: () => COMMANDS, autocomplete: () => ({ choices: [] }), wait: () => ({ ...text(''), messages: [] }),
    command: ({ p }) => text(`Demonstração: **/${p.name}** chegou ao bot com ${p.options && p.options !== '{}' ? `\`${p.options}\`` : 'nenhuma opção'}.`), component: () => text('Clique recebido.'), modal: () => text('Formulário recebido.'),
    members: ({ p }) => { const rows = matching(p.query).sort((a, b) => (p.sort === 'money' ? b.money - a.money : p.sort === 'call' ? b.callMs - a.callMs : b.xp - a.xp)); return { rows: pageOf(rows, p.page, 25), total: rows.length, pageSize: 25, xpOn: true, moneyOn: true, currency: 'Auroras' }; },
    member: ({ p }) => { const row = people.find((item) => item.id === p.userId) ?? refuse('Membro não encontrado.'), rank = people.indexOf(row) + 1;
      return { ...row, xpOn: true, moneyOn: true, currency: 'Auroras', levelInto: 320, levelNeeded: 1000, xpRank: rank, cash: Math.round(row.money / 4), bank: Math.round(row.money * 0.75), moneyRank: rank, callTotalMs: row.callMs * 6, callRank: rank, mutedText: false, mutedVoice: false, joinedAt: Date.now() - rank * 20 * DAY,
        roles: memberRoles(row.id), editableRoles: ROLES.filter((role) => role.position < 19).map((role) => role.id), warns: rank % 3 === 0 ? 1 : 0, cases: rank % 3 === 0 ? [{ number: rank, type: 'WARN', reason: 'Spam no geral', at: Date.now() - 4 * DAY, active: true }] : [], ...(row.id === bia.id && { vip: { plan: 'VIP Ouro', expiresAt: Date.now() + 10 * DAY } }) }; },

    catalog: ({ s }) => catalog(s),
    'catalog-category': ({ s, p }) => { const found = s.categories.find((item) => item.id === p.id); if (found) found.name = p.name; else s.categories.push({ id: hex(), name: p.name, products: [] }); return catalog(s); },
    'catalog-category-delete': ({ s, p }) => { s.categories = s.categories.filter((item) => item.id !== p.id); return catalog(s); },
    'catalog-product': ({ s, p }) => { const data = { name: p.name, description: p.description, priceCents: cents(p.price) }, found = list(s).find((item) => item.id === p.id);
      if (found) Object.assign(found, data); else { const fresh = { id: hex(), ...data, store: { on: false, delivery: 'manual', stock: null, keys: 0, hasContent: false } }, parent = p.parentId && list(s).find((item) => item.id === p.parentId); if (parent) (parent.variants ??= []).push(fresh); else s.categories.find((item) => item.id === p.categoryId).products.push(fresh); }
      return catalog(s); },
    'catalog-product-delete': ({ s, p }) => { for (const category of s.categories) { category.products = category.products.filter((item) => item.id !== p.id); for (const item of category.products) if (item.variants) item.variants = item.variants.filter((variant) => variant.id !== p.id); } return catalog(s); },
    'catalog-store': ({ s, p }) => { const item = list(s).find((row) => row.id === p.id), before = item.store; item.store = { on: p.inStore === '1', delivery: p.delivery, stock: p.stock ? Number(p.stock) : null, keys: before.keys + (p.delivery === 'keys' && p.content ? 1 : 0), hasContent: before.hasContent || (p.delivery === 'text' && Boolean(p.content)), roleId: p.roleId || null,
      benefit: p.delivery === 'benefit' ? { kind: p.kind, ref: p.ref || undefined, from: p.from || undefined, days: p.days ? Number(p.days) : undefined, amount: p.amount ? Number(p.amount) : undefined, recurring: p.recurring === '1' } : null }; return catalog(s); },
    'catalog-keys-clear': ({ s, p }) => { list(s).find((item) => item.id === p.id).store.keys = 0; return catalog(s); },
    store: ({ s }) => store(s), 'store-receiver': ({ s, p }) => { s.seller = store(s).receivers.find((item) => item.id === p.userId); return store(s); },
    'store-coupon': ({ s, p }) => { s.coupons.push({ code: p.code.toUpperCase(), value: p.discount, uses: 0, maxUses: p.maxUses ? Number(p.maxUses) : null, expiresAt: p.days ? Date.now() + Number(p.days) * DAY : null, seller: p.sellerId ? personOf(p.sellerId).name : null }); return store(s); },
    'store-coupon-delete': ({ s, p }) => { s.coupons = s.coupons.filter((item) => item.code !== p.code); return store(s); },
    'store-report': ({ s, p }) => report(s, p.days), 'store-csv': ({ s, p }) => ['pedido;data;comprador;vendedor;total', ...paidIn(s, p.days).map((row) => [row.id, new Date(row.at).toISOString(), row.buyer.name, row.seller, (row.chargedCents / 100).toFixed(2).replace('.', ',')].join(';'))].join('\n'),
    orders: ({ s, p }) => { const rows = s.orders.filter((item) => (!p.buyerId || item.buyer.id === p.buyerId) && (!p.filter || p.filter === 'all' || item.status === p.filter || item.delivery === p.filter)); return { orders: pageOf(rows, p.page, 10), total: rows.length, pageSize: 10, toHand: s.orders.filter((item) => item.delivery === 'manual').length, buyer: p.buyerId ? personOf(p.buyerId).name : null }; },
    order: ({ s, p }) => order(s, p.id), 'order-resend': ({ s, p }) => order(s, p.id, 'Entrega enviada de novo.'), 'order-check': ({ s, p }) => order(s, p.id, 'O pagamento ainda não caiu.'),
    'order-handed': ({ s, p }) => { Object.assign(order(s, p.id) && s.orders.find((item) => item.id === p.id), p.handed === '1' ? { delivery: 'done', handedBy: 'Ana' } : { delivery: 'manual', handedBy: null }); return order(s, p.id, 'Salvo.'); },
    'order-refund': ({ s, p }) => { const item = s.orders.find((row) => row.id === p.id); Object.assign(item, { status: 'refunded', refundedCents: item.chargedCents, netCents: 0, canRefund: false, canRecord: false }); item.events.push({ at: Date.now(), text: 'Dinheiro devolvido (demonstração)', by: 'Ana' }); return order(s, p.id, 'Devolvido.'); },
    'order-refund-record': ({ s, p }) => { const item = s.orders.find((row) => row.id === p.id); item.refundedCents = p.value ? cents(p.value) : item.chargedCents; item.netCents = Math.max(0, item.chargedCents - item.refundedCents - (item.feeCents ?? 0)); return order(s, p.id, 'Devolução anotada.'); },
    customers: ({ s }) => ({ customers: others.map((member) => customer(s, member.id)).filter((item) => item.purchases).sort((a, b) => b.spentCents - a.spentCents) }), customer: ({ s, p }) => customer(s, p.userId),
    'customer-save': ({ s, p }) => { s.profiles[p.userId] = { contact: p.contact && 'guardado cifrado', note: p.note && 'guardada cifrada' }; return customer(s, p.userId); }, // chega cifrado, como no bot
    commissions: ({ s }) => commissions(s), 'commission-rate': ({ s, p }) => { s.rates[p.userId || 'default'] = p.percent; return commissions(s); }, 'commission-pay': ({ s, p }) => { s.payouts[p.userId] = (s.payouts[p.userId] ?? 0) + Number(p.cents); return commissions(s); },
    benefits: ({ s }) => benefits(s), 'benefit-retry': ({ s, p }) => benefit(s, p.id, { status: 'active', attention: false, problem: null, expiresAt: Date.now() + 30 * DAY }), 'benefit-resolve': ({ s, p }) => benefit(s, p.id, { status: 'handled', attention: false, problem: null }), 'benefit-revoke': ({ s, p }) => benefit(s, p.id, { status: 'revoked', expiresAt: null }),
    pix: ({ s, user }) => pix(s, user),
    'pix-save': ({ s, p, user }) => { const owner = s.pix.find((item) => (p.id ? item.keys.some((key) => key.id === p.id) : item.id === (p.userId || user))) ?? refuse('Vendedor não encontrado.'), key = owner.keys.find((item) => item.id === p.id); if (key) Object.assign(key, { value: p.value, name: p.name }); else owner.keys.push({ id: hex(), type: p.type, value: p.value, name: p.name }); return pix(s, user); },
    'pix-delete': ({ s, p, user }) => { for (const item of s.pix) item.keys = item.keys.filter((key) => key.id !== p.id); return pix(s, user); },
    'mp-save': ({ s, p, user }) => account(s, p.userId, user, { mercadoPago: 'CONTA_DEMO', service: p.service || 'mercadopago', maxInstallments: 12, card: 0, cardFee: '0' }), 'mp-delete': ({ s, p, user }) => account(s, p.userId, user, { mercadoPago: null, service: null }),
    'mp-card': ({ s, p, user }) => account(s, p.userId, user, { card: Number(p.max) }), 'mp-fee': ({ s, p, user }) => account(s, p.userId, user, { cardFee: p.fee }),

    security: ({ s, p }) => { const rows = s.incidents.filter((item) => (!p.type || item.type === p.type) && (!p.userId || item.userId === p.userId) && (!p.status || (p.status === 'queue' ? ['pending', 'contested'].includes(item.status) : item.status === p.status)));
      return { health: [['automod', 'AutoMod do Discord'], ['ai', 'Texto e imagens por IA'], ['links', 'Links suspeitos'], ['raid', 'Invasão em massa'], ['nuke', 'Destruição em massa']].map(([key, label]) => ({ key, label, state: 'on', detail: '' })), aiDownSince: null, stats: { detected: 48, blocked: 39, waiting: s.incidents.filter((item) => ['pending', 'contested'].includes(item.status)).length },
        quarantined: s.quarantined, bots: [{ userId: '800000000000000050', name: 'MusicaBot', permissions: 'Administrador' }], incidents: pageOf(rows, p.page, 25), total: rows.length, page: Number(p.page || 0), pageSize: 25, names: Object.fromEntries(MEMBERS.map((member) => [member.id, member.name])) }; },
    'security-review': ({ s, p, user }) => { Object.assign(s.incidents.find((item) => String(item.id) === p.id) ?? refuse('Incidente não encontrado.'), { status: p.decision === 'dismiss' ? 'dismissed' : 'confirmed', note: p.note || null, reviewerId: user, reviewedAt: Date.now() }); return 'Decisão registrada.'; },
    'security-release': ({ s, p }) => { s.quarantined = s.quarantined.filter((item) => item.userId !== p.userId); return 'Cargos devolvidos.'; },

    tickets: ({ s, user }) => board(s, user), ticket: ({ s, p }) => details(s, p.id),
    'tickets-closed': ({ s, p }) => { const rows = s.closed.filter((item) => `${item.client.name} ${item.client.id}`.toLowerCase().includes((p.client ?? '').toLowerCase())); return { rows: pageOf(rows, p.page, 10), more: rows.length > (Number(p.page || 0) + 1) * 10 }; },
    'ticket-reply': ({ s, p, user }) => { const item = ticketOf(s, p.id); s.messages[p.id].push({ id: hex(), author: personOf(user).name, at: Date.now(), text: p.text }); item.firstResponseAt ??= Date.now(); item.lastAt = Date.now(); return details(s, p.id); },
    'ticket-update': ({ s, p }) => { const item = ticketOf(s, p.id); if (p.field === 'state') item.state = p.value; if (p.field === 'priority') item.priority = Number(p.value); if (p.field === 'tags') item.tags = p.value ? p.value.split(',') : []; if (p.field === 'agent') item.agent = p.value ? personOf(p.value) : null;
      if (p.field === 'category') Object.assign(item, { categoryId: p.value, category: { suporte: 'Suporte', vendas: 'Vendas', denuncia: 'Denúncias' }[p.value] }); return { ticket: item }; },
    'ticket-close': ({ s, p }) => { const item = ticketOf(s, p.id); s.tickets = s.tickets.filter((row) => row !== item); s.closed.unshift({ ...item, status: 'CLOSED', closedAt: Date.now(), rating: null, transcriptUrl: null }); return 'Ticket fechado.'; },
    'ticket-available': ({ s, p }) => { s.available = p.on === '1'; return s.available ? 'Você está recebendo tickets.' : 'Você não recebe novos tickets.'; },
    'ticket-stats': ({ s }) => { const numbers = (n) => ({ handled: n, firstResponseMs: 11 * MIN, resolutionMs: 3 * HOUR, rating: 4.6, ratings: Math.round(n / 2), missedDeadline: 2 }); return { ...numbers(23), pending: s.tickets.length, waiting: s.tickets.filter((item) => !item.agent).length, late: 2, ranking: [{ agent: personOf(caio.id), ...numbers(15) }, { agent: personOf(ana.id), ...numbers(8) }] }; },
    'ticket-ai': ({ s, p }) => ({ text: p.mode === 'summary' ? 'O cliente comprou ontem e diz que não recebeu. Falta conferir a entrega do pedido.' : 'Oi! Conferi o seu pedido e a entrega foi reenviada agora. Pode olhar suas mensagens diretas?', used: ++s.ai, limit: 300 }),

    'backup-create': async ({ guild, user }) => { await sql`INSERT INTO guild_backups (id, guild_id, version, trigger, status, created_by, storage, size_bytes, counts, finished_at) SELECT ${randomUUID()}, ${guild}, coalesce(max(version), 0) + 1, 'manual', 'ready', ${user}, 'local', 2300000, ${{ role: ROLES.length, channel: CHANNELS.length, members: 1240 }}::jsonb, now() FROM guild_backups WHERE guild_id = ${guild}`; return 'Backup concluído.'; },
    'backup-diff': () => CHANGES, 'backup-preview': ({ p }) => { const chosen = JSON.parse(p.keys); return { hash: 'a'.repeat(64), deletes: CHANGES.filter((item) => chosen.includes(item.key) && item.op === 'delete').length, steps: CHANGES.filter((item) => chosen.includes(item.key)).map((item) => ({ ...item, because: null })) }; },
    'backup-restore': async ({ guild, p, user }) => { const chosen = JSON.parse(p.keys), steps = CHANGES.filter((item) => chosen.includes(item.key)).map(({ name, op }) => ({ name, op, status: 'ok', detail: null })), id = randomUUID();
      await sql`INSERT INTO guild_backup_restores (id, guild_id, backup_id, requested_by, total) VALUES (${id}, ${guild}, ${p.id}, ${user}, ${steps.length})`;
      setTimeout(() => void sql`UPDATE guild_backup_restores SET status = 'done', steps = ${steps}::jsonb, finished_at = now() WHERE id = ${id}`, 6000).unref(); return 'Restauração iniciada.'; },
    'backup-delete': async ({ guild, p }) => { await sql`UPDATE guild_backups SET status = 'deleted' WHERE id = ${p.id} AND guild_id = ${guild}`; return 'Backup excluído.'; },
    'backup-settings': async ({ guild, p }) => { const settings = { 'backup:interval-hours': p.interval, 'backup:keep': p.keep, 'backup:keep-days': p.keepDays }; await sql`UPDATE guild_config SET settings = settings || ${settings}::jsonb WHERE guild_id = ${guild}`; return 'Configuração salva.'; },

    automations: ({ s }) => automations(s), 'automation-delete': ({ s, p }) => { s.automations = s.automations.filter((item) => item.id !== p.id); return automations(s); },
    'automation-save': ({ s, p }) => { const found = s.automations.find((item) => item.id === p.id), definition = JSON.parse(p.definition); if (found) Object.assign(found, { name: p.name, definition }); else s.automations.push({ id: randomUUID(), name: p.name, state: 'off', definition, nextRunAt: null, lastRun: null }); return automations(s); },
    'automation-state': ({ s, p }) => { s.automations.find((item) => item.id === p.id).state = p.state; return automations(s); }, 'automation-duplicate': ({ s, p }) => { const found = s.automations.find((item) => item.id === p.id); s.automations.push({ ...structuredClone(found), id: randomUUID(), name: `${found.name} (cópia)`, state: 'off' }); return automations(s); },
    'automation-simulate': ({ p }) => { const definition = JSON.parse(p.definition); return { matched: true, conditions: definition.conditions.map(() => true), steps: simulate(definition) }; },
    'automation-runs': ({ s, p }) => ({ runs: p.before ? [] : s.automations.filter((item) => !p.id || item.id === p.id).map((item, i) => ({ id: 10 - i, name: item.name, trigger: automationCatalog([]).triggers.find((row) => row.key === item.definition.trigger)?.label ?? '', userId: others[i].id, test: item.state === 'test', status: 'done', note: null, at: Date.now() - (i + 1) * 3 * HOUR, steps: simulate(item.definition).map((step) => ({ ...step, detail: null })) })) }),

    vip: ({ s }) => s.vip, 'vip-search': ({ p }) => { const rows = matching(p.query).map(({ id, name, username }) => ({ id, name, username, avatar: '' })); return { rows: pageOf(rows, p.page, 25), total: rows.length, pageSize: 25 }; },
    'vip-call': ({ s, p }) => { s.vip.call.name = p.name; return s.vip; }, 'vip-role': ({ s, p }) => { s.vip.role = { name: p.name, color: p.color, icon: p.emoji || null }; return s.vip; }, 'vip-reveal': ({ s, p }) => { s.vip.reveal = p.on === '1'; return s.vip; },
    'vip-access': ({ s, p }) => { s.vip.access = s.vip.access.filter((item) => item.id !== p.userId); if (p.on === '1') s.vip.access.push(personOf(p.userId)); return s.vip; }, 'vip-access-all': ({ s, p }) => { s.vip.access = p.on === '1' ? others.map((member) => personOf(member.id)) : []; return s.vip; },

    templates: ({ s }) => library(s), 'template-delete': ({ s, p }) => { s.templates = s.templates.filter((item) => item.id !== p.id); return library(s); },
    'template-save': ({ s, p }) => { const template = parseTemplate(p.template), own = s.templates.find((item) => item.id === p.id); if (own) own.template = template; else s.templates.push({ id: hex(), own: true, template }); return library(s); },
    'template-preview': ({ p }) => templatePlan(p),
    'template-apply': async ({ s, p, progress }) => { const { template, steps } = templatePlan(p), items = steps.filter((step) => !['KEEP'].includes(step.action)).map(({ id, name, action }) => ({ id, name, action, status: action === 'SKIP' ? 'SKIPPED' : 'PENDING' })), startedAt = new Date().toISOString();
      for (const third of [1, 2]) { await progress({ done: Math.round((items.length * third) / 3), total: items.length, failed: 0, items }); await pause(1800); }
      const result = { done: items.length, total: items.length, failed: 0, items: items.map((item) => ({ ...item, status: item.status === 'PENDING' ? 'DONE' : item.status })) }; s.run = { name: template.name, startedAt, status: 'finished', report: result }; return result; },
  };
};

/** O site deixa qualquer pessoa logada pedir estes; quem recusa é o bot, com as mesmas frases. */
function guard(kind, user, p) {
  if (/^ticket(s|$|s?-(closed|reply|update|close|available|stats|ai)$)/.test(kind) && ![ana.id, caio.id].includes(user)) refuse('Só quem está na equipe de uma categoria de ticket acessa a central.');
  if (/^(pix|mp)(-|$)/.test(kind)) {
    if (![ana.id, duda.id].includes(user)) refuse('Só quem tem o cargo de vendedor cadastra chaves Pix. O dono do servidor vê as de todos.');
    if (user !== ana.id && p.userId && p.userId !== user) refuse('Só o dono do servidor mexe na conta de outro vendedor.');
  }
  if (/^vip(-|$)/.test(kind) && user !== bia.id && user !== ana.id) refuse('Você não tem um VIP ativo neste servidor.');
}

export function startBot(sql, repo) {
  const folder = join(repo, 'src/main/resources/templates');
  const builtins = readdirSync(folder).map((file) => ({ id: file.replace('.json', ''), own: false, template: parseTemplate(readFileSync(join(folder, file), 'utf8')) }));
  const run = handlers(sql, builtins);
  const answer = async ({ id, guild_id: guild, user_id: user, kind, payload: p }) => {
    let status = 'done', result;
    try {
      guard(kind, user, p);
      const progress = (value) => sql`UPDATE dashboard_actions SET result = ${JSON.stringify(value)} WHERE id = ${id}`;
      const value = Object.hasOwn(run, kind) ? await run[kind]({ s: stateOf(guild), p, user, guild, progress }) : 'Feito (demonstração: nada foi ao Discord).';
      result = typeof value === 'string' ? value : JSON.stringify(value);
    } catch (error) { status = 'failed'; result = error.message; }
    await sql`UPDATE dashboard_actions SET status = ${status}, result = ${result} WHERE id = ${id}`;
  };
  const beat = async () => {
    await sql`UPDATE bot_guilds SET last_seen_at = now()`;
    await sql`UPDATE community_live SET updated_at = now()`;
    await sql`UPDATE hosted_bots SET status = CASE WHEN enabled AND NOT billing_suspended THEN 'online' END, status_at = now()`;
  };
  void beat();
  setInterval(() => void beat(), 30_000).unref();
  const tick = async () => {
    try {
      for (const row of await sql`UPDATE dashboard_actions SET status = 'running' WHERE status = 'pending' RETURNING id, guild_id, user_id, kind, payload`) void answer(row).catch((error) => console.error(`bot (${row.kind}):`, error));
      await sql`UPDATE support_requests SET status = 'done', result = CASE kind WHEN 'invite' THEN 'https://discord.gg/demonstracao' END, expires_at = now() + interval '1 hour' WHERE status = 'pending'`;
    } catch (error) { console.error('bot:', error); }
    setTimeout(tick, 150).unref();
  };
  void tick();
}
