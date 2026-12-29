import { describe, expect, it } from 'vitest';
import ticketFiles, { readRef } from '../ticket-files';

// O bot gera este mesmo valor em TicketIngestClientTest.
const REF = '1.2.3.9422fafa79b1cbd76f7e33f7e6e307a3f1e34ee85ddd4bbae96ff26c1d0c3cc3';

describe('ticket files', () => {
  it('reads an address signed by the bot', () => {
    expect(readRef(REF, 'test')).toEqual({ guildId: '1', channelId: '2', messageId: '3' });
  });

  it('refuses another file, another secret or no secret at all', () => {
    expect(readRef(REF.replace('1.2.3', '1.2.4'), 'test')).toBeNull();
    expect(readRef(REF, 'other')).toBeNull();
    expect(readRef(REF, '')).toBeNull();
    expect(readRef(undefined, 'test')).toBeNull();
  });

  it('answers 403 before touching the database', async () => {
    const response = await ticketFiles(new Request('https://x/api/ticket-files', { method: 'POST', body: '{"ref":"1.2.3"}' }));
    expect(response.status).toBe(403);
  });
});
