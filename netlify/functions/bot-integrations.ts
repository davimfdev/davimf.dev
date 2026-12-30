import type { Handler } from '@netlify/functions';
import { allowedOrigin } from './lib/cors';
import { requireGuildAccess } from './lib/dashboard/guildAccess';
import { changeIntegrations, integrationHistory, IntegrationsError, listIntegrations } from './lib/dashboard/integrations';

const json = (statusCode: number, body: unknown) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  body: JSON.stringify(body),
});

/** Tela Integrações: GET lista (ou traz o histórico de uma), POST muda. */
export const handler: Handler = async (event) => {
  if (!['GET', 'POST'].includes(event.httpMethod)) return { statusCode: 405, body: 'Method Not Allowed' };
  if (!allowedOrigin(event)) return json(403, { error: { code: 'BAD_ORIGIN', message: 'Origin not allowed.' } });
  let input: { guildId?: string; integrationId?: string; action?: unknown; input?: unknown };
  try {
    input = event.httpMethod === 'GET' ? event.queryStringParameters ?? {} : JSON.parse(event.body ?? '{}') ?? {};
  } catch {
    return json(400, { error: { code: 'INVALID_JSON', message: 'Invalid JSON body.' } });
  }
  try {
    const access = await requireGuildAccess(event, input.guildId);
    if (!access.ok) return json(access.status, { error: { code: access.code, message: 'Guild access denied.' } });
    if (event.httpMethod === 'POST') return json(200, await changeIntegrations(access, input.action, input.input));
    return json(200, input.integrationId ? await integrationHistory(access, input.integrationId) : await listIntegrations(access));
  } catch (error) {
    if (error instanceof IntegrationsError) return json(error.status, { error: { code: error.code, message: 'Pedido recusado.', field: error.field } });
    console.error('bot-integrations failed', error);
    return json(500, { error: { code: 'INTERNAL_ERROR', message: 'Erro interno. Veja o log do site.' } });
  }
};
