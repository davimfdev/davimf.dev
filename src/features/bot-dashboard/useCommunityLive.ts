import { useEffect, useState } from 'react';
import { communityLiveUrl, dashboardApi, type CommunityLive } from './api';

/** `polling`: a conexão ao vivo não passou e a página pergunta de tempos em tempos. `lost`: nem isso. */
export type LiveLink = 'connecting' | 'live' | 'polling' | 'lost';

const FIRST_MESSAGE = 10_000;
export const RETRY = 30_000;

/** O estado do servidor por Server-Sent Events. O navegador reconecta sozinho; se não der, consulta a cada 30s e tenta de novo. */
export function useCommunityLive(guildId: string): { live: CommunityLive | null; link: LiveLink } {
  const [live, setLive] = useState<CommunityLive | null>(null);
  const [link, setLink] = useState<LiveLink>('connecting');

  useEffect(() => {
    let source: EventSource | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let run = 0;

    const stop = () => { run++; clearTimeout(timer); source?.close(); source = undefined; };
    const fallback = async () => {
      stop();
      const mine = run;
      try {
        const next = await dashboardApi.communityLive(guildId);
        if (mine !== run) return;
        setLive(next); setLink('polling');
      } catch {
        if (mine !== run) return;
        setLink('lost');
      }
      timer = setTimeout(start, RETRY);
    };
    // Um proxy que segura a resposta deixa a conexão aberta e muda: sem prazo, a página ficaria parada.
    const expect = () => { clearTimeout(timer); timer = setTimeout(() => void fallback(), FIRST_MESSAGE); };
    const start = () => {
      stop();
      if (document.hidden) return;
      if (typeof EventSource === 'undefined') { void fallback(); return; }
      const opened = source = new EventSource(communityLiveUrl(guildId), { withCredentials: true });
      expect();
      opened.onmessage = (event: MessageEvent<string>) => { clearTimeout(timer); setLive(JSON.parse(event.data)); setLink('live'); };
      opened.onerror = () => { if (opened.readyState === EventSource.CLOSED) void fallback(); else expect(); };
    };

    start();
    document.addEventListener('visibilitychange', start);
    return () => { stop(); document.removeEventListener('visibilitychange', start); };
  }, [guildId]);

  return { live, link };
}
