import { randomUUID } from 'node:crypto';
import { botSql, type DashboardSql, type SqlRow } from '../botDb';
import { writeAudit } from './audit';
import type { GuildAccess } from './types';

export const COLLECTION_TABLES = {
  'ticket-categories': 'ticket_categories',
  'self-roles': 'self_role_panels',
  'level-rewards': 'level_rewards',
  quiz: 'quiz_questions',
  'shop-items': 'shop_items',
  'action-types': 'fac_action_types',
  'vip-plans': 'vip_plans',
  'verification-questions': 'verification_questions',
  'ticket-states': 'ticket_states',
  'ticket-tags': 'ticket_tags',
  'ticket-replies': 'ticket_replies',
} as const;

export type CollectionName = keyof typeof COLLECTION_TABLES;

export class CollectionError extends Error {
  constructor(public status: 400 | 404 | 422, public code: string, public field?: string) { super(code); }
}

type Rule = {
  type: 'text' | 'int' | 'bool' | 'role' | 'roles' | 'category';
  required?: boolean;
  max?: number;
  min?: number;
  options?: readonly string[];
  pattern?: RegExp;
};

const text = (max: number, required = false): Rule => ({ type: 'text', max, required });
const int = (min: number, max: number, required = false): Rule => ({ type: 'int', min, max, required });

/** Campos aceitos por coleção (nome = coluna no banco), com os mesmos limites dos formulários do /setup. */
const RULES: Record<CollectionName, Record<string, Rule>> = {
  'ticket-categories': {
    name: text(80, true),
    // Vai no nome do canal: só emoji unicode, nada de :atalho:, emoji do servidor ou texto.
    emoji: { ...text(8), pattern: /^[^<>:a-z0-9]+$/i },
    description: text(200),
    discord_category_id: { type: 'category', required: true },
    staff_role_ids: { type: 'roles', required: true, max: 20 },
    first_response_minutes: int(1, 43_200),
    resolution_minutes: int(1, 525_600),
    auto_assign: { type: 'bool' },
    // Uma pergunta por linha: o formulário do Discord tem 5 campos (o motivo usa um) e rótulos de até 45, fora o * de obrigatória.
    form_questions: { ...text(190), pattern: /^[^\n]{1,46}(\n[^\n]{1,46}){0,3}$/ },
  },
  'self-roles': {
    title: text(80, true),
    description: text(400),
    style: { ...text(10, true), options: ['buttons', 'menu'] },
    unique_choice: { type: 'bool' },
    role_ids: { type: 'roles', max: 25 },
  },
  'level-rewards': { level: int(1, 99_999, true), role_id: { type: 'role', required: true } },
  quiz: {
    question: text(200, true), correct: text(80, true), wrong1: text(80, true), wrong2: text(80, true), wrong3: text(80, true),
  },
  'shop-items': {
    type: { ...text(10, true), options: ['ROLE_PERM', 'ROLE_TEMP', 'CUSTOM'] },
    role_id: { type: 'role' },
    name: text(80, true),
    description: text(300),
    price: int(1, 999_999_999, true),
    duration_s: int(1, 28 * 86_400), // teto do bot (Durations.MAX_MILLIS)
    stock: int(1, 999_999_999),
    per_user: int(1, 999_999_999),
  },
  'action-types': {
    name: text(80, true),
    category: { ...text(10, true), options: ['PEQUENA', 'GRANDE'] },
    max_contingent: int(0, 9999, true),
    min_contingent: int(0, 9999, true),
    dirty_money: int(0, 999_999_999, true),
  },
  'vip-plans': {
    name: text(80, true),
    xp_bonus_pct: int(0, 9999, true),
    eco_bonus_pct: int(0, 9999, true),
    default_duration_minutes: int(1, 99_999 * 1440),
    has_call: { type: 'bool' },
    use_control_role: { type: 'bool' },
    discord_category_id: { type: 'category' },
    vip_role_id: { type: 'role' },
  },
  'verification-questions': { prompt: text(45, true) }, // teto do rótulo de campo no Discord
  'ticket-states': { name: text(40, true), position: int(0, 99, true) },
  'ticket-tags': { name: text(40, true) },
  'ticket-replies': { title: text(80, true), body: text(1800, true) },
};

type Clean = Record<string, string | number | boolean | string[] | null>;

function cleanValue(rule: Rule, raw: unknown, field: string): Clean[string] {
  const fail = (code: string): never => { throw new CollectionError(422, code, field); };
  if (rule.type === 'bool') return raw === true;
  if (rule.type === 'roles') {
    const ids = Array.isArray(raw) ? [...new Set(raw.map(String))] : [];
    if (rule.required && !ids.length) fail('REQUIRED');
    if (ids.length > (rule.max ?? 25)) fail('TOO_MANY');
    return ids;
  }
  const value = raw === null || raw === undefined ? '' : String(raw).trim();
  if (!value) return rule.required ? fail('REQUIRED') : null;
  if (rule.type === 'int') {
    const number = Number(value); // BIGINT chega do banco como texto
    if (!Number.isInteger(number)) fail('INVALID_TYPE');
    if (number < (rule.min ?? 0) || number > (rule.max ?? Infinity)) fail('OUT_OF_RANGE');
    return number;
  }
  if (rule.max !== undefined && value.length > rule.max) fail('TOO_LONG');
  if (rule.options && !rule.options.includes(value)) fail('INVALID_ENUM');
  if (rule.pattern && !rule.pattern.test(value)) fail('INVALID_FORMAT');
  return value;
}

/** Valida o formulário e confere que cargos e categorias são mesmo deste servidor. */
async function clean(name: CollectionName, guildId: string, data: Record<string, unknown>, sql: DashboardSql): Promise<Clean> {
  const rules = Object.entries(RULES[name]);
  const out: Clean = Object.fromEntries(rules.map(([field, rule]) => [field, cleanValue(rule, data[field], field)]));
  if (name === 'shop-items') {
    if (out.type === 'CUSTOM') out.role_id = null;
    else if (!out.role_id) throw new CollectionError(422, 'REQUIRED', 'role_id');
    if (out.type !== 'ROLE_TEMP') out.duration_s = null;
    else if (!out.duration_s) throw new CollectionError(422, 'REQUIRED', 'duration_s');
  }
  for (const [field, rule] of rules) {
    const value = out[field];
    if ((rule.type === 'role' || rule.type === 'roles') && value && (value as string | string[]).length) {
      const ids = Array.isArray(value) ? value : [String(value)];
      const rows = await sql`SELECT role_id, bot_can_assign FROM guild_roles_snapshot WHERE guild_id = ${guildId} AND role_id = ANY(${ids}::text[])`;
      if (rows.length < ids.length) throw new CollectionError(422, 'ROLE_NOT_FOUND', field);
      // Quem atende ticket já tem o cargo; os demais é o bot que entrega.
      if (name !== 'ticket-categories' && rows.some((row) => !row.bot_can_assign)) throw new CollectionError(422, 'ROLE_NOT_ASSIGNABLE', field);
    }
    if (rule.type === 'category' && value) {
      const rows = await sql`SELECT 1 FROM guild_channels_snapshot WHERE guild_id = ${guildId} AND channel_id = ${value} AND type = 'CATEGORY'`;
      if (!rows[0]) throw new CollectionError(422, 'CHANNEL_NOT_FOUND', field);
    }
  }
  return out;
}

/** Traduz os erros esperados do banco; o resto sobe. */
async function guarded<T>(run: () => Promise<T>): Promise<T> {
  try { return await run(); } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === '23505') throw new CollectionError(422, 'NAME_TAKEN', 'name');
    if (code === '23503') throw new CollectionError(422, 'IN_USE');
    throw error;
  }
}

export async function listCollection(name: CollectionName, access: GuildAccess, sql: DashboardSql = botSql): Promise<SqlRow[]> {
  const guildId = access.guildId;
  switch (name) {
    case 'ticket-categories': return sql`SELECT * FROM ticket_categories WHERE guild_id = ${guildId} ORDER BY position, created_at`;
    case 'self-roles': return sql`SELECT p.*, coalesce((SELECT jsonb_agg(o.role_id ORDER BY o.position) FROM self_role_options o WHERE o.panel_id = p.id), '[]'::jsonb) AS role_ids
      FROM self_role_panels p WHERE p.guild_id = ${guildId} AND p.enabled ORDER BY p.created_at, p.id`;
    case 'level-rewards': return sql`SELECT level AS id, * FROM level_rewards WHERE guild_id = ${guildId} ORDER BY level`;
    case 'quiz': return sql`SELECT * FROM quiz_questions WHERE guild_id = ${guildId} ORDER BY id`;
    case 'shop-items': return sql`SELECT * FROM shop_items WHERE guild_id = ${guildId} AND enabled ORDER BY price, id`;
    case 'action-types': return sql`SELECT * FROM fac_action_types WHERE guild_id = ${guildId} ORDER BY name, id`;
    case 'vip-plans': return sql`SELECT * FROM vip_plans WHERE guild_id = ${guildId} ORDER BY position, created_at`;
    case 'verification-questions': return sql`SELECT * FROM verification_questions WHERE guild_id = ${guildId} ORDER BY position`;
    case 'ticket-states': return sql`SELECT * FROM ticket_states WHERE guild_id = ${guildId} ORDER BY position, created_at`;
    case 'ticket-tags': return sql`SELECT * FROM ticket_tags WHERE guild_id = ${guildId} ORDER BY name`;
    case 'ticket-replies': return sql`SELECT * FROM ticket_replies WHERE guild_id = ${guildId} ORDER BY title`;
  }
}

/** Tetos das telas do bot: 25 opções por menu, 8 painéis em auto-cargos e 5 campos por formulário. */
const LIMITS: Partial<Record<CollectionName, number>> = { 'ticket-categories': 25, 'level-rewards': 25, 'shop-items': 25, 'vip-plans': 25, 'self-roles': 8, 'verification-questions': 5, 'ticket-states': 10, 'ticket-tags': 25, 'ticket-replies': 25 };

async function checkLimit(name: CollectionName, access: GuildAccess, data: Clean, sql: DashboardSql) {
  const limit = LIMITS[name];
  if (!limit) return;
  const rows = await listCollection(name, access, sql);
  const replaces = name === 'level-rewards' && rows.some((row) => Number(row.level) === data.level);
  if (rows.length >= limit && !replaces) throw new CollectionError(422, 'LIMIT_REACHED', name);
}

export async function createCollectionItem(
  name: CollectionName, access: GuildAccess, input: Record<string, unknown>, sql: DashboardSql = botSql,
): Promise<SqlRow> {
  const guildId = access.guildId;
  const data = await clean(name, guildId, input, sql);
  await checkLimit(name, access, data, sql);
  const id = randomUUID();
  const rows = await guarded(async () => {
    switch (name) {
      case 'ticket-categories': return sql`INSERT INTO ticket_categories (id, guild_id, name, emoji, description, discord_category_id, staff_role_ids, first_response_minutes, resolution_minutes, auto_assign, form_questions)
        VALUES (${id}, ${guildId}, ${data.name}, ${data.emoji}, ${data.description}, ${data.discord_category_id}, ${data.staff_role_ids}::jsonb, ${data.first_response_minutes}, ${data.resolution_minutes}, ${data.auto_assign}, ${data.form_questions}) RETURNING *`;
      case 'self-roles': {
        await sql`INSERT INTO self_role_panels (id, guild_id, title, description, style, unique_choice)
          VALUES (${id}, ${guildId}, ${data.title}, ${data.description}, ${data.style}, ${data.unique_choice})`;
        return saveSelfRole(guildId, id, data, sql);
      }
      // Como no /setup: repetir um nível troca o cargo dele.
      case 'level-rewards': return sql`INSERT INTO level_rewards (guild_id, level, role_id) VALUES (${guildId}, ${data.level}, ${data.role_id})
        ON CONFLICT (guild_id, level) DO UPDATE SET role_id = EXCLUDED.role_id RETURNING level AS id, *`;
      case 'quiz': return sql`INSERT INTO quiz_questions (id, guild_id, question, correct, wrong1, wrong2, wrong3)
        VALUES (${id}, ${guildId}, ${data.question}, ${data.correct}, ${data.wrong1}, ${data.wrong2}, ${data.wrong3}) RETURNING *`;
      case 'shop-items': return sql`INSERT INTO shop_items (guild_id, type, role_id, name, description, price, duration_s, stock, per_user, enabled, created_at)
        VALUES (${guildId}, ${data.type}, ${data.role_id}, ${data.name}, ${data.description}, ${data.price}, ${data.duration_s}, ${data.stock}, ${data.per_user}, true, ${Date.now()}) RETURNING *`;
      case 'action-types': return sql`INSERT INTO fac_action_types (id, guild_id, name, category, max_contingent, min_contingent, dirty_money)
        VALUES (${id}, ${guildId}, ${data.name}, ${data.category}, ${data.max_contingent}, ${data.min_contingent}, ${data.dirty_money}) RETURNING *`;
      case 'vip-plans': return sql`INSERT INTO vip_plans (id, guild_id, name, xp_bonus_pct, eco_bonus_pct, default_duration_minutes, has_call, use_control_role, discord_category_id, vip_role_id)
        VALUES (${id}, ${guildId}, ${data.name}, ${data.xp_bonus_pct}, ${data.eco_bonus_pct}, ${data.default_duration_minutes}, ${data.has_call}, ${data.use_control_role}, ${data.discord_category_id}, ${data.vip_role_id}) RETURNING *`;
      case 'verification-questions': return sql`INSERT INTO verification_questions (id, guild_id, position, prompt)
        SELECT ${id}, ${guildId}, coalesce(max(position) + 1, 0), ${data.prompt} FROM verification_questions WHERE guild_id = ${guildId} RETURNING *`;
      case 'ticket-states': return sql`INSERT INTO ticket_states (id, guild_id, name, position) VALUES (${id}, ${guildId}, ${data.name}, ${data.position}) RETURNING *`;
      case 'ticket-tags': return sql`INSERT INTO ticket_tags (id, guild_id, name) VALUES (${id}, ${guildId}, ${data.name}) RETURNING *`;
      case 'ticket-replies': return sql`INSERT INTO ticket_replies (id, guild_id, title, body) VALUES (${id}, ${guildId}, ${data.title}, ${data.body}) RETURNING *`;
    }
  });
  await writeAudit({ actorUserId: access.userId, accessLevel: access.accessLevel, targetGuildId: guildId, method: 'POST', route: '/api/bot-config-collection', operation: 'create', resourceType: name, resourceId: String(rows[0].id), changeSummary: data, result: 'success' }, sql);
  return rows[0];
}

/** Grava o painel e troca a lista de cargos numa instrução só; o rótulo é o nome do cargo, como no /setup. */
function saveSelfRole(guildId: string, id: string, data: Clean, sql: DashboardSql): Promise<SqlRow[]> {
  return sql`WITH panel AS (
      UPDATE self_role_panels SET title = ${data.title}, description = ${data.description}, style = ${data.style}, unique_choice = ${data.unique_choice}
        WHERE guild_id = ${guildId} AND id = ${id} RETURNING *
    ), removed AS (
      DELETE FROM self_role_options o USING panel WHERE o.panel_id = panel.id AND o.role_id <> ALL(${data.role_ids}::text[])
    ), kept AS (
      INSERT INTO self_role_options (panel_id, role_id, label, position)
        SELECT panel.id, r.role_id, r.name, picked.place FROM panel, unnest(${data.role_ids}::text[]) WITH ORDINALITY AS picked(role_id, place)
          JOIN guild_roles_snapshot r ON r.guild_id = ${guildId} AND r.role_id = picked.role_id
        ON CONFLICT (panel_id, role_id) DO UPDATE SET label = EXCLUDED.label, position = EXCLUDED.position
    ) SELECT panel.*, to_jsonb(${data.role_ids}::text[]) AS role_ids FROM panel`;
}

export async function updateCollectionItem(
  name: CollectionName, access: GuildAccess, resourceId: string, input: Record<string, unknown>, sql: DashboardSql = botSql,
): Promise<SqlRow> {
  const guildId = access.guildId;
  const data = await clean(name, guildId, input, sql);
  const rows = await guarded(async () => {
    switch (name) {
      case 'ticket-categories': return sql`UPDATE ticket_categories SET name=${data.name}, emoji=${data.emoji}, description=${data.description}, discord_category_id=${data.discord_category_id}, staff_role_ids=${data.staff_role_ids}::jsonb, first_response_minutes=${data.first_response_minutes}, resolution_minutes=${data.resolution_minutes}, auto_assign=${data.auto_assign}, form_questions=${data.form_questions} WHERE guild_id=${guildId} AND id=${resourceId} RETURNING *`;
      case 'self-roles': return saveSelfRole(guildId, resourceId, data, sql);
      case 'level-rewards': return sql`UPDATE level_rewards SET role_id=${data.role_id} WHERE guild_id=${guildId} AND level::text=${resourceId} RETURNING level AS id, *`;
      case 'quiz': return sql`UPDATE quiz_questions SET question=${data.question}, correct=${data.correct}, wrong1=${data.wrong1}, wrong2=${data.wrong2}, wrong3=${data.wrong3} WHERE guild_id=${guildId} AND id=${resourceId} RETURNING *`;
      case 'shop-items': return sql`UPDATE shop_items SET type=${data.type}, role_id=${data.role_id}, name=${data.name}, description=${data.description}, price=${data.price}, duration_s=${data.duration_s}, stock=${data.stock}, per_user=${data.per_user} WHERE guild_id=${guildId} AND id::text=${resourceId} RETURNING *`;
      case 'action-types': return sql`UPDATE fac_action_types SET name=${data.name}, category=${data.category}, max_contingent=${data.max_contingent}, min_contingent=${data.min_contingent}, dirty_money=${data.dirty_money} WHERE guild_id=${guildId} AND id=${resourceId} RETURNING *`;
      case 'vip-plans': return sql`UPDATE vip_plans SET name=${data.name}, xp_bonus_pct=${data.xp_bonus_pct}, eco_bonus_pct=${data.eco_bonus_pct}, default_duration_minutes=${data.default_duration_minutes}, has_call=${data.has_call}, use_control_role=${data.use_control_role}, discord_category_id=${data.discord_category_id}, vip_role_id=${data.vip_role_id}, updated_at=now() WHERE guild_id=${guildId} AND id=${resourceId} RETURNING *`;
      case 'verification-questions': return sql`UPDATE verification_questions SET prompt=${data.prompt} WHERE guild_id=${guildId} AND id=${resourceId} RETURNING *`;
      case 'ticket-states': return sql`UPDATE ticket_states SET name=${data.name}, position=${data.position} WHERE guild_id=${guildId} AND id=${resourceId} RETURNING *`;
      case 'ticket-tags': return sql`UPDATE ticket_tags SET name=${data.name} WHERE guild_id=${guildId} AND id=${resourceId} RETURNING *`;
      case 'ticket-replies': return sql`UPDATE ticket_replies SET title=${data.title}, body=${data.body} WHERE guild_id=${guildId} AND id=${resourceId} RETURNING *`;
    }
  });
  if (!rows[0]) throw new CollectionError(404, 'RESOURCE_NOT_FOUND');
  await writeAudit({ actorUserId: access.userId, accessLevel: access.accessLevel, targetGuildId: guildId, method: 'PATCH', route: '/api/bot-config-collection', operation: 'update', resourceType: name, resourceId, changeSummary: data, result: 'success' }, sql);
  return rows[0];
}

/** Loja e auto-cargos só são desativados (compras e painéis antigos dependem da linha); o resto é apagado, como no /setup. */
export async function removeCollectionItem(
  name: CollectionName, access: GuildAccess, resourceId: string, sql: DashboardSql = botSql,
): Promise<void> {
  const guildId = access.guildId;
  const rows = await guarded(async () => {
    switch (name) {
      case 'shop-items': return sql`UPDATE shop_items SET enabled = false WHERE guild_id = ${guildId} AND id::text = ${resourceId} RETURNING *`;
      case 'self-roles': return sql`UPDATE self_role_panels SET enabled = false WHERE guild_id = ${guildId} AND id = ${resourceId} RETURNING *`;
      case 'ticket-categories': return sql`DELETE FROM ticket_categories WHERE guild_id = ${guildId} AND id = ${resourceId} RETURNING *`;
      case 'level-rewards': return sql`DELETE FROM level_rewards WHERE guild_id = ${guildId} AND level::text = ${resourceId} RETURNING *`;
      case 'quiz': return sql`DELETE FROM quiz_questions WHERE guild_id = ${guildId} AND id = ${resourceId} RETURNING *`;
      case 'action-types': return sql`DELETE FROM fac_action_types WHERE guild_id = ${guildId} AND id = ${resourceId} RETURNING *`;
      case 'vip-plans': return sql`DELETE FROM vip_plans WHERE guild_id = ${guildId} AND id = ${resourceId} RETURNING *`;
      case 'verification-questions': return sql`DELETE FROM verification_questions WHERE guild_id = ${guildId} AND id = ${resourceId} RETURNING *`;
      case 'ticket-states': return sql`DELETE FROM ticket_states WHERE guild_id = ${guildId} AND id = ${resourceId} RETURNING *`;
      case 'ticket-tags': return sql`DELETE FROM ticket_tags WHERE guild_id = ${guildId} AND id = ${resourceId} RETURNING *`;
      case 'ticket-replies': return sql`DELETE FROM ticket_replies WHERE guild_id = ${guildId} AND id = ${resourceId} RETURNING *`;
    }
  });
  if (!rows[0]) throw new CollectionError(404, 'RESOURCE_NOT_FOUND');
  await writeAudit({ actorUserId: access.userId, accessLevel: access.accessLevel, targetGuildId: guildId, method: 'DELETE', route: '/api/bot-config-collection', operation: 'delete', resourceType: name, resourceId, changeSummary: { removed: rows[0] }, result: 'success' }, sql);
}
