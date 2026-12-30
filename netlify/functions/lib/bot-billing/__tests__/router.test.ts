import { afterEach, describe, expect, it, vi } from 'vitest';
import { BOT_PLANS_PATHS as SERVER_PATHS } from '../../../../../server/src/routes/functions';
import { BOT_PLANS_PATHS, routeBotPlansRequest } from '../router';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('../../dashboard/session', async (original) => ({ ...(await original<object>()), requireDashboardSession: session }));

const request = (path: string, method = 'GET', body?: unknown, origin = 'https://davimf.dev') =>
  new Request(`https://davimf.dev/api/bot-plans/${path}`, { method, headers: { origin, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
const as = (userId: string) => session.mockResolvedValue({ ok: true, session: { userId, accessToken: 't' } });

afterEach(() => { session.mockReset(); vi.unstubAllEnvs(); });

describe('rotas das assinaturas', () => {
  it('o servidor conhece as mesmas rotas', () => { expect([...SERVER_PATHS].sort()).toEqual([...BOT_PLANS_PATHS].sort()); });

  it('exige login, e as de administração exigem o suporte', async () => {
    session.mockResolvedValue({ ok: false, code: 'UNAUTHENTICATED' });
    expect((await routeBotPlansRequest(request('contracts'))).status).toBe(401);
    vi.stubEnv('BOT_SUPPORT_USER_IDS', '999999999999999999');
    as('100000000000000001');
    for (const [path, method] of [['admin', 'GET'], ['admin/history', 'GET'], ['admin/grant', 'POST'], ['admin/cancel', 'POST'], ['admin/unlink', 'POST'],
      ['admin/adopt', 'POST'], ['admin/module', 'PUT'], ['admin/settings', 'PUT'], ['admin/promotion', 'PUT']]) {
      expect((await routeBotPlansRequest(request(path, method, method === 'GET' ? undefined : {}))).status, path).toBe(403);
    }
  });

  it('recusa outra origem, corpo inválido, falta de aceite e número de cartão', async () => {
    as('100000000000000001');
    expect((await routeBotPlansRequest(request('contracts', 'POST', {}, 'https://outro.dev'))).status).toBe(403);
    expect((await routeBotPlansRequest(request('contracts/quote', 'POST', { contractId: 'x', modules: 'Sales' }))).status).toBe(404);
    expect((await routeBotPlansRequest(request('contracts', 'POST', { email: 'a@b.co', modules: [], interval: 'month' }))).status).toBeGreaterThanOrEqual(400);
    expect((await routeBotPlansRequest(request('contracts/auto-renew', 'POST', { contractId: 'x', cardNumber: '4111111111111111' }))).status).toBe(400);
  });
});
