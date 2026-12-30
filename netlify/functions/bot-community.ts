import type { Handler } from '@netlify/functions';
import { PERIODS, readCommunityReport } from './lib/dashboard/community';
import { requireGuildAccess } from './lib/dashboard/guildAccess';

const json = (statusCode: number, body: unknown) => ({ statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** Histórico da comunidade num período de 7, 30 ou 90 dias. */
export const handler: Handler = async (event) => {
  if (event.httpMethod !== 'GET') return { statusCode: 405, body: 'Method Not Allowed' };
  const { guildId, days: raw } = event.queryStringParameters ?? {};
  const days = Number(raw ?? 30);
  if (!PERIODS.includes(days)) return json(400, { error: { code: 'INVALID_PERIOD', message: 'Escolha 7, 30 ou 90 dias.' } });
  const access = await requireGuildAccess(event, guildId);
  if (!access.ok) return json(access.status, { error: { code: access.code, message: 'Guild access denied.' } });
  try {
    return json(200, await readCommunityReport(access.guildId, days));
  } catch (error) {
    console.error('bot-community failed', error);
    return json(500, { error: { code: 'INTERNAL_ERROR', message: 'Os números não puderam ser lidos agora.' } });
  }
};
