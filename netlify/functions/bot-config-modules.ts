import type { Handler } from '@netlify/functions';
import { allowedOrigin } from './lib/cors';
import { writeAudit } from './lib/dashboard/audit';
import { requireGuildAccess } from './lib/dashboard/guildAccess';
import { ModulesError, updateDisabledModules } from './lib/dashboard/modules';

const json = (statusCode: number, body: unknown) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export const handler: Handler = async (event) => {
  if (event.httpMethod !== 'PATCH') return { statusCode: 405, body: 'Method Not Allowed' };
  if (!allowedOrigin(event)) return json(403, { error: { code: 'BAD_ORIGIN', message: 'Origin not allowed.' } });
  let body: { guildId?: string; disabled?: unknown; reason?: unknown };
  try {
    body = JSON.parse(event.body ?? '{}');
  } catch {
    return json(400, { error: { code: 'INVALID_JSON', message: 'Invalid JSON body.' } });
  }
  const access = await requireGuildAccess(event, body.guildId);
  if (!access.ok) return json(access.status, { error: { code: access.code, message: 'Guild access denied.' } });
  try {
    return json(200, { ok: true, disabled: await updateDisabledModules(access, body.disabled, body.reason) });
  } catch (error) {
    if (error instanceof ModulesError) {
      await writeAudit({
        actorUserId: access.userId, accessLevel: access.accessLevel, targetGuildId: access.guildId,
        method: 'PATCH', route: '/api/bot-config-modules', operation: 'update-modules',
        resourceType: 'disabled_modules', changeSummary: { code: error.code }, result: 'rejected',
      });
      return json(error.status, { error: { code: error.code, message: 'Module change rejected.' } });
    }
    console.error('bot-config-modules failed', error);
    return json(500, { error: { code: 'INTERNAL_ERROR', message: 'Internal error.' } });
  }
};
