import { z } from 'zod';
import type { Scope } from './catalog';

export type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';
export type ApiRoute = {
  /** Nome da operação no bot. */
  op: string;
  method: Method;
  /** Relativo a /api/v1. Os `{campos}` viram parâmetros da operação. */
  path: string;
  scope: Scope;
  /** Módulo que também precisa estar ligado. */
  module?: 'Sales' | 'Tickets';
  summary: string;
  description?: string;
  query?: z.ZodObject;
  body?: z.ZodObject;
  response: z.ZodType;
};

const snowflake = z.string().regex(/^\d{15,20}$/).describe('ID do Discord');
const date = z.string().describe('Data e hora em ISO 8601 (UTC)');
const text = (max: number) => z.string().trim().min(1).max(max);

/** Os `{campos}` que podem aparecer em `path`. */
export const PATH_PARAMS: Record<string, z.ZodString> = {
  user_id: snowflake,
  role_id: snowflake,
  charge_id: z.string().regex(/^[\w-]{1,64}$/),
  ticket_id: z.string().regex(/^[\w-]{1,64}$/),
};

const person = z.object({ id: snowflake, username: z.string(), display_name: z.string(), avatar_url: z.string(), bot: z.boolean() });
const roleChange = z.object({ user_id: snowflake, role_id: snowflake, has_role: z.boolean(), changed: z.boolean() });
const xp = z.object({ user_id: snowflake, xp: z.number().int(), level: z.number().int() });
const balance = z.object({ user_id: snowflake, cash: z.number().int(), bank: z.number().int(), currency: z.string() });
const amount = z.strictObject({
  amount: z.number().int().min(-1_000_000_000).max(1_000_000_000).refine((n) => n !== 0, 'não pode ser zero').describe('Positivo soma, negativo tira. Zero não vale.'),
});
const charge = z.object({
  id: z.string(), status: z.enum(['pending', 'paid', 'closed']), buyer_id: snowflake, amount_cents: z.number().int(), description: z.string(),
  external_reference: z.string().nullable(), channel_id: snowflake, message_id: snowflake, created_at: date, paid_at: date.nullable(),
});
const ticket = z.object({
  id: z.string(), status: z.enum(['open', 'closing', 'closed']), category: z.string().nullable(), creator_id: snowflake,
  staff_id: snowflake.nullable(), channel_id: snowflake, reason: z.string().nullable(),
});

/** A tabela que manda em tudo: roteamento, validação, escopo e documentação saem daqui. */
export const ROUTES: ApiRoute[] = [
  {
    op: 'guild.get', method: 'GET', path: '/guild', scope: 'guild:read', summary: 'Informações do servidor',
    response: z.object({
      id: snowflake, name: z.string(), icon_url: z.string().nullable(), member_count: z.number().int(), created_at: date,
      modules: z.object({ sales: z.boolean(), tickets: z.boolean(), xp: z.boolean(), economy: z.boolean() }),
    }),
  },
  {
    op: 'members.search', method: 'GET', path: '/members', scope: 'members:read', summary: 'Buscar membros',
    description: 'Pelo começo do nome ou pelo ID. Não há como listar o servidor inteiro.',
    query: z.strictObject({ query: z.string().trim().min(2).max(100), limit: z.coerce.number().int().min(1).max(25).default(25) }),
    response: z.object({ members: z.array(person) }),
  },
  {
    op: 'members.get', method: 'GET', path: '/members/{user_id}', scope: 'members:read', summary: 'Um membro e os cargos dele',
    response: person.extend({ joined_at: date, role_ids: z.array(snowflake) }),
  },
  {
    op: 'roles.list', method: 'GET', path: '/roles', scope: 'roles:read', summary: 'Cargos do servidor',
    description: '`assignable` diz se esta integração pode dar ou tirar o cargo agora.',
    response: z.object({
      roles: z.array(z.object({ id: snowflake, name: z.string(), color: z.number().int(), position: z.number().int(), assignable: z.boolean() })),
    }),
  },
  {
    op: 'roles.add', method: 'PUT', path: '/members/{user_id}/roles/{role_id}', scope: 'roles:write', summary: 'Dar um cargo liberado',
    description: 'Só os cargos escolhidos no dashboard. Cargos com permissão de moderação ou administração são sempre recusados.', response: roleChange,
  },
  {
    op: 'roles.remove', method: 'DELETE', path: '/members/{user_id}/roles/{role_id}', scope: 'roles:write', summary: 'Tirar um cargo liberado', response: roleChange,
  },
  {
    op: 'messages.send', method: 'POST', path: '/messages', scope: 'messages:write', summary: 'Enviar uma mensagem',
    description: 'Só nos canais escolhidos no dashboard. Menções aparecem, mas não notificam ninguém.',
    body: z.strictObject({ channel_id: snowflake, content: text(2000) }), response: z.object({ id: snowflake, channel_id: snowflake }),
  },
  { op: 'xp.get', method: 'GET', path: '/members/{user_id}/xp', scope: 'xp:read', summary: 'XP e nível', response: xp },
  {
    op: 'xp.add', method: 'POST', path: '/members/{user_id}/xp', scope: 'xp:write', summary: 'Dar ou tirar XP',
    description: 'Subir de nível dá os cargos de recompensa e o aviso de sempre. O XP não fica negativo.', body: amount, response: xp,
  },
  { op: 'balance.get', method: 'GET', path: '/members/{user_id}/balance', scope: 'economy:read', summary: 'Saldo na economia', response: balance },
  {
    op: 'balance.add', method: 'POST', path: '/members/{user_id}/balance', scope: 'economy:write', summary: 'Creditar ou debitar a carteira',
    description: 'Mexe só na carteira (`cash`). Um débito maior que o saldo é recusado com `insufficient_funds`.', body: amount, response: balance,
  },
  {
    op: 'charges.create', method: 'POST', path: '/charges', scope: 'charges:write', module: 'Sales', summary: 'Criar uma cobrança',
    description: 'O bot publica a cobrança no canal e o comprador paga pelo botão da mensagem. O dinheiro vai para quem recebe o da loja; a API não escolhe o destino. O valor é em centavos de real.',
    body: z.strictObject({
      user_id: snowflake.describe('Quem vai pagar'), channel_id: snowflake, amount_cents: z.number().int().min(100).max(10_000_000), description: text(100),
      external_reference: text(100).optional().describe('O número do pedido no seu sistema; volta na consulta e no webhook'),
    }),
    response: charge,
  },
  {
    op: 'charges.get', method: 'GET', path: '/charges/{charge_id}', scope: 'charges:read', module: 'Sales', summary: 'Consultar uma cobrança',
    description: 'Só as criadas pela própria integração. `closed`: cancelada ou vencida.', response: charge,
  },
  {
    op: 'tickets.list', method: 'GET', path: '/tickets', scope: 'tickets:read', module: 'Tickets', summary: 'Tickets mais recentes',
    query: z.strictObject({ status: z.enum(['open', 'closing', 'closed']).default('open'), limit: z.coerce.number().int().min(1).max(50).default(25) }),
    response: z.object({ tickets: z.array(ticket) }),
  },
  {
    op: 'tickets.categories', method: 'GET', path: '/tickets/categories', scope: 'tickets:read', module: 'Tickets', summary: 'Categorias de ticket',
    response: z.object({ categories: z.array(z.object({ id: z.string(), name: z.string(), description: z.string().nullable() })) }),
  },
  { op: 'tickets.get', method: 'GET', path: '/tickets/{ticket_id}', scope: 'tickets:read', module: 'Tickets', summary: 'Um ticket', response: ticket },
  {
    op: 'tickets.create', method: 'POST', path: '/tickets', scope: 'tickets:write', module: 'Tickets', summary: 'Abrir um ticket para um membro',
    description: 'Vale o limite de um ticket aberto por categoria; o segundo é recusado com `ticket_refused`.',
    body: z.strictObject({ user_id: snowflake, category_id: z.string().min(1).max(64), reason: text(500) }), response: ticket,
  },
];

const isParam = (segment: string) => segment.startsWith('{');

/** Rota e parâmetros do caminho. `/tickets/categories` ganha de `/tickets/{ticket_id}` por vir antes na tabela. */
export function matchRoute(method: string, path: string): { route: ApiRoute; params: Record<string, string> } | 'not_found' | 'wrong_method' {
  const parts = path.split('/').slice(1);
  const found = ROUTES.filter((route) => {
    const segments = route.path.split('/').slice(1);
    return segments.length === parts.length
      && segments.every((segment, i) => (isParam(segment) ? PATH_PARAMS[segment.slice(1, -1)].safeParse(parts[i]).success : segment === parts[i]));
  });
  if (!found.length) return 'not_found';
  const route = found.find((candidate) => candidate.method === method);
  if (!route) return 'wrong_method';
  const params = Object.fromEntries(route.path.split('/').slice(1).flatMap((segment, i) => (isParam(segment) ? [[segment.slice(1, -1), parts[i]]] : [])));
  return { route, params };
}

/** Para o Express, que registra cada caminho. */
export const API_PATHS = [...new Set(ROUTES.map((route) => `/api/v1${route.path.replace(/\{(\w+)\}/g, ':$1')}`)), '/api/v1/openapi.json'];
