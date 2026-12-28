import type { Handler } from '@netlify/functions';
import { allowedOrigin } from './lib/cors';
import { configuredSupportIds } from './lib/dashboard/guildAccess';
import { HostedBotError, listHostedBots, removeHostedBot, saveHostedBot, setHostedBotEnabled } from './lib/dashboard/hostedBots';
import { requireDashboardSession } from './lib/dashboard/session';

const json = (statusCode: number, body: unknown) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

/** Bots da instalação única. Só o suporte global entra, inclusive para listar. */
export const handler: Handler = async (event) => {
  if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(event.httpMethod)) return { statusCode: 405, body: 'Method Not Allowed' };
  if (!allowedOrigin(event)) return json(403, { error: { code: 'BAD_ORIGIN', message: 'Origin not allowed.' } });
  const session = await requireDashboardSession(event);
  if (!session.ok) return json(401, { error: { code: session.code, message: 'Unauthorized' } });
  const { userId } = session.session;
  if (!configuredSupportIds().has(userId)) return json(403, { error: { code: 'SUPPORT_ONLY', message: 'Só o suporte global gerencia os bots.' } });

  try {
    if (event.httpMethod === 'GET') return json(200, await listHostedBots());
    let body: { token?: unknown; clientName?: unknown; botUserId?: unknown; enabled?: unknown };
    try {
      body = JSON.parse(event.body ?? '{}') ?? {};
    } catch {
      return json(400, { error: { code: 'INVALID_JSON', message: 'Invalid JSON body.' } });
    }
    if (event.httpMethod === 'POST') return json(200, await saveHostedBot(userId, body.token, body.clientName));
    if (event.httpMethod === 'PATCH') await setHostedBotEnabled(userId, body.botUserId, body.enabled);
    else await removeHostedBot(userId, body.botUserId);
    return json(200, { ok: true });
  } catch (error) {
    if (error instanceof HostedBotError) return json(error.status, { error: { code: error.code, message: error.message } });
    console.error('bot-hosted failed', error);
    return json(500, { error: { code: 'INTERNAL_ERROR', message: 'Erro interno. Veja o log do site.' } });
  }
};
