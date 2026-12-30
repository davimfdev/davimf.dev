import { eventStream, readCommunityLive } from './lib/dashboard/community';
import { requireGuildAccess } from './lib/dashboard/guildAccess';

/** Como o servidor está agora: JSON, ou uma conexão que avisa a cada mudança quando o navegador pede text/event-stream. */
export default async (req: Request): Promise<Response> => {
  if (req.method !== 'GET') return new Response('Method Not Allowed', { status: 405 });
  const guildId = new URL(req.url).searchParams.get('guildId') ?? undefined;
  const access = await requireGuildAccess({ headers: { cookie: req.headers.get('cookie') ?? undefined } }, guildId);
  if (!access.ok) return Response.json({ error: { code: access.code, message: 'Guild access denied.' } }, { status: access.status });
  if (!req.headers.get('accept')?.includes('text/event-stream')) {
    try {
      return Response.json(await readCommunityLive(access.guildId));
    } catch (error) {
      console.error('bot-community-live failed', error);
      return Response.json({ error: { code: 'INTERNAL_ERROR', message: 'O estado do servidor não pôde ser lido agora.' } }, { status: 500 });
    }
  }
  return new Response(eventStream(() => readCommunityLive(access.guildId)), {
    // X-Accel-Buffering: sem isto o Nginx segura os avisos até juntar um bloco.
    headers: { 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' },
  });
};
