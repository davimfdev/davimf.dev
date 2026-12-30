import { z } from 'zod';
import { EVENTS, SCOPES } from './catalog';
import { PATH_PARAMS, ROUTES, type ApiRoute } from './routes';

type Json = Record<string, unknown>;

function schema(type: z.ZodType, io: 'input' | 'output' = 'output'): Json {
  const json = z.toJSONSchema(type, { io }) as Json;
  delete json.$schema;
  return json;
}

const EXAMPLE_ID = '123456789012345678';
/** Um corpo por operação, usado na documentação e conferido contra o schema nos testes. */
export const BODY_EXAMPLES: Record<string, Json> = {
  'messages.send': { channel_id: EXAMPLE_ID, content: 'O servidor da cidade voltou!' },
  'xp.add': { amount: 250 },
  'balance.add': { amount: -500 },
  'charges.create': { user_id: EXAMPLE_ID, channel_id: EXAMPLE_ID, amount_cents: 4990, description: 'Pacote de 1000 coins', external_reference: 'pedido-1042' },
  'tickets.create': { user_id: EXAMPLE_ID, category_id: 'a1b2c3d4', reason: 'Denúncia aberta dentro do jogo' },
};

export const EVENT_EXAMPLES: Record<keyof typeof EVENTS, Json> = {
  'member.joined': { user_id: EXAMPLE_ID, username: 'ana', bot: false },
  'member.left': { user_id: EXAMPLE_ID, username: 'ana', bot: false },
  'member.level_up': { user_id: EXAMPLE_ID, old_level: 4, level: 5 },
  'ticket.opened': { ticket_id: 'a1b2c3d4', category: 'Suporte', creator_id: EXAMPLE_ID, staff_id: null, channel_id: EXAMPLE_ID },
  'ticket.closed': { ticket_id: 'a1b2c3d4', category: 'Suporte', creator_id: EXAMPLE_ID, staff_id: EXAMPLE_ID, channel_id: EXAMPLE_ID },
  'payment.confirmed': { charge_id: '0b6f1c1e-7c0f-4a53-9d0e-0f4f0e7e2b11', external_reference: 'pedido-1042', buyer_id: EXAMPLE_ID, amount_cents: 4990 },
  'vip.granted': { user_id: EXAMPLE_ID, plan_id: 'ouro', plan: 'Ouro', expires_at: '2027-01-30T12:00:00Z' },
  'vip.expired': { user_id: EXAMPLE_ID, plan_id: 'ouro', plan: 'Ouro', expires_at: '2027-01-30T12:00:00Z' },
  'vip.revoked': { user_id: EXAMPLE_ID, plan_id: 'ouro', plan: 'Ouro', expires_at: '2027-01-30T12:00:00Z' },
};

const ERRORS: Record<string, string> = {
  400: 'Campos inválidos ou Idempotency-Key ausente',
  401: 'Chave ausente, inválida, vencida ou revogada',
  403: 'Falta escopo, ou o cargo, canal ou módulo não está liberado',
  404: 'Não encontrado',
  409: 'Recusado pelo estado atual (módulo desligado, saldo insuficiente, pedido em andamento)',
  422: 'Idempotency-Key já usada em outro pedido',
  429: 'Limite por minuto ou cota do dia; veja Retry-After',
  500: 'Erro interno; em `outcome_unknown`, confira antes de repetir com outra chave',
  502: 'O Discord ou o bot recusou',
  503: 'O bot está fora do ar e nada foi feito; pode repetir',
  504: 'O bot demorou demais em uma consulta',
};

function operation(route: ApiRoute): Json {
  const write = route.method !== 'GET';
  const parameters: Json[] = [...route.path.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({ name, in: 'path', required: true, schema: schema(PATH_PARAMS[name]) }));
  if (route.query) {
    const query = schema(route.query, 'input') as { properties: Json; required?: string[] };
    for (const [name, value] of Object.entries(query.properties)) parameters.push({ name, in: 'query', required: query.required?.includes(name) ?? false, schema: value });
  }
  if (write) parameters.push({ $ref: '#/components/parameters/IdempotencyKey' });
  const codes = Object.keys(ERRORS).filter((code) => (write ? code !== '504' : code !== '422'));
  return {
    operationId: route.op.replace('.', '_'),
    tags: [route.scope.split(':')[0]],
    summary: route.summary,
    description: [route.description, `Escopo: \`${route.scope}\`.${route.module ? ` Exige o módulo ${route.module} ligado.` : ''}`].filter(Boolean).join('\n\n'),
    parameters,
    ...(route.body ? { requestBody: { required: true, content: { 'application/json': { schema: schema(route.body, 'input'), example: BODY_EXAMPLES[route.op] } } } } : {}),
    responses: {
      200: { description: 'OK', content: { 'application/json': { schema: schema(route.response) } } },
      ...Object.fromEntries(codes.map((code) => [code, { description: ERRORS[code], content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } }])),
    },
  };
}

export function openApiDocument(): Json {
  const paths: Record<string, Json> = {};
  for (const route of ROUTES) (paths[route.path] ??= {})[route.method.toLowerCase()] = operation(route);
  return {
    openapi: '3.1.0',
    info: {
      title: 'BaseBot Integrations API',
      version: '1.0.0',
      description: 'Integra servidores FiveM, sites, n8n e outros sistemas ao bot de um servidor do Discord. '
        + 'Cada chave vale para um servidor e uma integração, com os escopos escolhidos no dashboard.\n\n'
        + `Escopos:\n${Object.entries(SCOPES).map(([scope, label]) => `- \`${scope}\`: ${label}`).join('\n')}`,
    },
    servers: [{ url: 'https://davimf.dev/api/v1' }],
    security: [{ ApiKey: [] }],
    paths,
    webhooks: Object.fromEntries(Object.entries(EVENTS).map(([type, label]) => [type, {
      post: {
        summary: label,
        parameters: [{ $ref: '#/components/parameters/Signature' }],
        requestBody: {
          required: true,
          content: { 'application/json': {
            schema: { $ref: '#/components/schemas/Event' },
            example: { id: 'evt_5f0c2f5f0f6b4f0c8d6f1c1e7c0f4a53', type, guild_id: EXAMPLE_ID, created_at: '2026-12-30T12:00:00Z', data: EVENT_EXAMPLES[type as keyof typeof EVENTS] },
          } },
        },
        responses: { '2XX': { description: 'Recebido. Qualquer outra resposta, ou mais de 10 segundos, conta como falha e o bot tenta de novo.' } },
      },
    }])),
    components: {
      securitySchemes: { ApiKey: { type: 'http', scheme: 'bearer', description: 'A chave `bbk_...` criada no dashboard.' } },
      parameters: {
        IdempotencyKey: {
          name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string', minLength: 8, maxLength: 100 },
          description: 'Um valor único por operação. Repetir com o mesmo valor em até 24h devolve a mesma resposta, sem executar de novo.',
        },
        Signature: {
          name: 'X-BaseBot-Signature', in: 'header', required: true, schema: { type: 'string' },
          description: '`t=<segundos>,v1=<hex>`: HMAC-SHA256 de `<t>.<corpo>` com o segredo do webhook. Recuse se `t` tiver mais de 5 minutos.',
        },
      },
      schemas: {
        Error: schema(z.object({ error: z.object({ code: z.string(), message: z.string(), details: z.array(z.object({ field: z.string(), message: z.string() })).optional() }) })),
        Event: schema(z.object({ id: z.string(), type: z.string(), guild_id: z.string(), created_at: z.string(), data: z.record(z.string(), z.unknown()) })),
      },
    },
  };
}
