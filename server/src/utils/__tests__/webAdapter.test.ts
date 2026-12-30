import express from 'express';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runWebHandler } from '../webAdapter';

let close: (() => void) | undefined;
afterEach(() => close?.());

async function serve(response: () => Response): Promise<string> {
  const app = express();
  app.get('/', (req, res, next) => { runWebHandler(response, req, res).catch(next); });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  close = () => { server.closeAllConnections(); server.close(); };
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
}

describe('web adapter', () => {
  it('delivers an event stream while it is still open, and stops it when the client leaves', async () => {
    const cancel = vi.fn();
    const url = await serve(() => new Response(new ReadableStream({
      start(controller) { controller.enqueue(new TextEncoder().encode('data: 1\n\n')); }, cancel,
    }), { headers: { 'Content-Type': 'text/event-stream' } }));
    const abort = new AbortController();
    const response = await fetch(url, { signal: abort.signal });
    const { value } = await response.body!.getReader().read();
    expect(new TextDecoder().decode(value)).toBe('data: 1\n\n');
    abort.abort();
    await vi.waitFor(() => expect(cancel).toHaveBeenCalled());
  });

  it('keeps the length of ordinary answers', async () => {
    const response = await fetch(await serve(() => Response.json({ ok: true })));
    expect(response.headers.get('content-length')).toBe('11');
    expect(await response.json()).toEqual({ ok: true });
  });
});
