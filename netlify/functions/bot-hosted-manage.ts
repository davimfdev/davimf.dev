import type { Handler } from '@netlify/functions';
import { allowedOrigin } from './lib/cors';
import { configuredSupportIds } from './lib/dashboard/guildAccess';
import { manageHostedBot, readHostedBot } from './lib/dashboard/hostedBotManage';
import { HostedBotError } from './lib/dashboard/hostedBots';
import { requireDashboardSession } from './lib/dashboard/session';

const json = (statusCode: number, body: unknown) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

/** Um bot da instalação única: perfil, servidores, status e reinício. Só o suporte global entra. */
export const handler: Handler = async (event) => {
  if (!['GET', 'POST'].includes(event.httpMethod)) return { statusCode: 405, body: 'Method Not Allowed' };
  if (!allowedOrigin(event)) return json(403, { error: { code: 'BAD_ORIGIN', message: 'Origin not allowed.' } });
  const session = await requireDashboardSession(event);
  if (!session.ok) return json(401, { error: { code: session.code, message: 'Unauthorized' } });
  const { userId } = session.session;
  if (!configuredSupportIds().has(userId)) return json(403, { error: { code: 'SUPPORT_ONLY', message: 'Só o suporte global gerencia os bots.' } });

  try {
    if (event.httpMethod === 'GET') return json(200, await readHostedBot(event.queryStringParameters?.botUserId));
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(event.body ?? '{}') ?? {};
    } catch {
      return json(400, { error: { code: 'INVALID_JSON', message: 'Invalid JSON body.' } });
    }
    await manageHostedBot(userId, body);
    return json(200, { ok: true });
  } catch (error) {
    if (error instanceof HostedBotError) return json(error.status, { error: { code: error.code, message: error.message } });
    console.error('bot-hosted-manage failed', error);
    return json(500, { error: { code: 'INTERNAL_ERROR', message: 'Erro interno. Veja o log do site.' } });
  }
};
