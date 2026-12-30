import type { Handler } from '@netlify/functions';
import { listBackups } from './lib/dashboard/backups';
import { requireGuildAccess } from './lib/dashboard/guildAccess';

const json = (statusCode: number, body: unknown) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

/** Os backups e as restaurações do servidor. O que muda alguma coisa passa pelo bot, em bot-action. */
export const handler: Handler = async (event) => {
  if (event.httpMethod !== 'GET') return { statusCode: 405, body: 'Method Not Allowed' };
  const access = await requireGuildAccess(event, event.queryStringParameters?.guildId);
  if (!access.ok) return json(access.status, { error: { code: access.code, message: 'Guild access denied.' } });
  try {
    return json(200, await listBackups(access));
  } catch (error) {
    console.error('bot-backups failed', error);
    return json(500, { error: { code: 'INTERNAL_ERROR', message: 'Erro interno. Veja o log do site.' } });
  }
};
