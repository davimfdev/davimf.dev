import { describe, expect, it } from 'vitest';
import { handler as action } from '../bot-action';
import { handler as backups } from '../bot-backups';
import { handler as guilds } from '../bot-guilds';
import { handler as access } from '../bot-config-access';
import { handler as collection } from '../bot-config-collection';
import { handler as getConfig } from '../bot-config-get';
import { handler as modules } from '../bot-config-modules';
import { handler as patchConfig } from '../bot-config-patch';
import { handler as hosted } from '../bot-hosted';
import { handler as support } from '../bot-support';

describe('dashboard route guards', () => {
  it('requires a dashboard session for guild listing', async () => {
    const response = await guilds({ httpMethod: 'GET', headers: {} } as never, {} as never);
    if (!response) throw new Error('Expected response');
    expect(response.statusCode).toBe(401);
  });

  it('rejects a sync request from an invalid origin', async () => {
    const response = await guilds({ httpMethod: 'POST', headers: { origin: 'https://evil.example' } } as never, {} as never);
    if (!response) throw new Error('Expected response');
    expect(response.statusCode).toBe(403);
  });

  it('requires a dashboard session for config reads', async () => {
    const response = await getConfig({ httpMethod: 'GET', headers: {}, queryStringParameters: { guildId: 'g1' } } as never, {} as never);
    if (!response) throw new Error('Expected response');
    expect(response.statusCode).toBe(401);
  });

  it('rejects a mutating request from an invalid origin before auth', async () => {
    const response = await patchConfig({
      httpMethod: 'PATCH', headers: { origin: 'https://evil.example' }, body: JSON.stringify({ guildId: 'g1' }),
    } as never, {} as never);
    if (!response) throw new Error('Expected response');
    expect(response.statusCode).toBe(403);
  });

  it('requires a dashboard session for module switches', async () => {
    const response = await modules({
      httpMethod: 'PATCH', headers: { origin: 'https://davimf.dev' }, body: JSON.stringify({ guildId: 'g1', disabled: ['Facs'] }),
    } as never, {} as never);
    if (!response) throw new Error('Expected response');
    expect(response.statusCode).toBe(401);
  });

  it('requires a dashboard session to list the hosted bots', async () => {
    const response = await hosted({ httpMethod: 'GET', headers: {} } as never, {} as never);
    if (!response) throw new Error('Expected response');
    expect(response.statusCode).toBe(401);
  });

  it('requires a dashboard session for support invites and access', async () => {
    const response = await support({
      httpMethod: 'POST', headers: { origin: 'https://davimf.dev' }, body: JSON.stringify({ guildId: 'g1', kind: 'access' }),
    } as never, {} as never);
    if (!response) throw new Error('Expected response');
    expect(response.statusCode).toBe(401);
  });

  it('requires a dashboard session for the backups', async () => {
    const response = await backups({ httpMethod: 'GET', headers: {}, queryStringParameters: { guildId: 'g1' } } as never, {} as never);
    if (!response) throw new Error('Expected response');
    expect(response.statusCode).toBe(401);
  });

  it('requires a dashboard session for access reads', async () => {
    const response = await access({
      httpMethod: 'GET', headers: {}, queryStringParameters: { guildId: 'g1' },
    } as never, {} as never);
    if (!response) throw new Error('Expected response');
    expect(response.statusCode).toBe(401);
  });

  it('rejects collection mutations from an invalid origin before auth', async () => {
    const response = await collection({
      httpMethod: 'POST', headers: { origin: 'https://evil.example' },
      body: JSON.stringify({ guildId: 'g1', collection: 'ticket-categories', data: {} }),
    } as never, {} as never);
    if (!response) throw new Error('Expected response');
    expect(response.statusCode).toBe(403);
  });

  it('requires a dashboard session for the Pix keys', async () => {
    const response = await action({
      httpMethod: 'POST', headers: { origin: 'https://davimf.dev' }, body: JSON.stringify({ guildId: 'g1', kind: 'pix' }),
    } as never, {} as never);
    if (!response) throw new Error('Expected response');
    expect(response.statusCode).toBe(401);
  });
});
