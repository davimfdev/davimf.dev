// netlify/functions/ticket-files.ts
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Config } from '@netlify/functions';
import { botSql } from './lib/botDb';
import { readAction } from './lib/dashboard/actions';

const json = (b: unknown, status: number) =>
  new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

/** `guild.canal.mensagem.assinatura`, igual a TicketIngestClient.vaultRef no bot. Só quem abriu o transcript tem uma. */
export function readRef(ref: unknown, secret = process.env.TICKET_INGEST_SECRET) {
  const match = typeof ref === 'string' && /^((\d{1,20})\.(\d{1,20})\.(\d{1,20}))\.([0-9a-f]{64})$/.exec(ref);
  if (!match || !secret) return null;
  const [, address, guildId, channelId, messageId, signature] = match;
  const expected = createHmac('sha256', secret).update(address).digest();
  return timingSafeEqual(expected, Buffer.from(signature, 'hex')) ? { guildId, channelId, messageId } : null;
}

/** Links do Discord vencem em um dia: a cada abertura o bot busca novos no cofre. */
export default async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'Método não permitido.' }, 405);
  const body = await req.json().catch(() => null) as { ref?: unknown } | null;
  const ref = readRef(body?.ref);
  if (!ref) return json({ error: 'Arquivo inválido.' }, 403);
  try {
    const { guildId, channelId, messageId } = ref;
    const [row] = await botSql`INSERT INTO dashboard_actions (guild_id, user_id, kind, payload)
      VALUES (${guildId}, 'transcript', 'vault-urls', ${{ channelId, messageId }}::jsonb) RETURNING id`;
    const { status, result } = await readAction({ guildId, userId: 'transcript' }, String(row.id));
    if (status === 'failed') return json({ error: String(result) }, 502);
    if (status !== 'done') return json({ error: 'O bot não respondeu. Tente de novo em instantes.' }, 504);
    const urls = JSON.parse(String(result)) as string[];
    return urls.length ? json({ urls }, 200) : json({ error: 'Este arquivo não existe mais.' }, 404);
  } catch (err) {
    console.error('ticket-files:', err instanceof Error ? err.message : err);
    return json({ error: 'Erro interno.' }, 500);
  }
};

export const config: Config = { path: '/api/ticket-files' };
