import type { Handler } from '@netlify/functions';
import { allowedOrigin } from './lib/cors';
import { ActionError, createAction, readAction, SELLER_ACTIONS } from './lib/dashboard/actions';
import { requireGuildAccess, requireSellerLogin } from './lib/dashboard/guildAccess';
import { requireDashboardSession } from './lib/dashboard/session';

const json = (statusCode: number, body: unknown) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

/** Botões que agem no Discord: POST pede ao bot, GET acompanha a resposta. */
export const handler: Handler = async (event) => {
  if (!['GET', 'POST'].includes(event.httpMethod)) return { statusCode: 405, body: 'Method Not Allowed' };
  if (!allowedOrigin(event)) return json(403, { error: { code: 'BAD_ORIGIN', message: 'Origin not allowed.' } });
  let input: { guildId?: string; id?: string; kind?: unknown; payload?: unknown };
  try {
    input = event.httpMethod === 'GET' ? event.queryStringParameters ?? {} : JSON.parse(event.body ?? '{}') ?? {};
  } catch {
    return json(400, { error: { code: 'INVALID_JSON', message: 'Invalid JSON body.' } });
  }
  try {
    if (event.httpMethod === 'GET') {
      // O acesso foi conferido no POST e só quem pediu lê a resposta; conferir de novo gastaria o limite do Discord.
      const login = await requireDashboardSession(event);
      if (!login.ok) return json(401, { error: { code: login.code, message: 'Entre de novo.' } });
      return json(200, await readAction({ guildId: input.guildId ?? '', userId: login.session.userId }, input.id));
    }
    const access = await (SELLER_ACTIONS.has(String(input.kind)) ? requireSellerLogin : requireGuildAccess)(event, input.guildId);
    if (!access.ok) return json(access.status, { error: { code: access.code, message: 'Guild access denied.' } });
    return json(200, await createAction(access, input.kind, input.payload));
  } catch (error) {
    if (error instanceof ActionError) return json(error.status, { error: { code: error.code, message: 'Pedido recusado.', field: error.field } });
    console.error('bot-action failed', error);
    return json(500, { error: { code: 'INTERNAL_ERROR', message: 'Erro interno. Veja o log do site.' } });
  }
};
