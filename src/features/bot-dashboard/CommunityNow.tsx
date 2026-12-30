import type { ReactNode } from 'react';
import { Volume2 } from 'lucide-react';
import type { CommunityLive } from './api';
import { count, voice } from './communityFormat';
import type { LiveLink } from './useCommunityLive';

const time = (value: string) => new Date(value).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

function status(live: CommunityLive | null, link: LiveLink) {
  if (link === 'lost') return live?.updatedAt ? `Sem conexão. Números de ${time(live.updatedAt)}` : 'Sem conexão. Tentando de novo a cada 30 segundos';
  if (!live) return 'Conectando…';
  if (!live.online && live.updatedAt) return `Bot sem sinal. Números de ${time(live.updatedAt)}`;
  return link === 'live' ? 'Ao vivo' : 'Atualiza a cada 30 segundos';
}

const Stat = ({ label, children }: { label: string; children: ReactNode }) => <div><dt>{label}</dt><dd>{children}</dd></div>;

/** O servidor neste momento e o que já aconteceu hoje. */
export function CommunityNow({ live, link }: { live: CommunityLive | null; link: LiveLink }) {
  const state = live?.state;
  const inCall = state?.calls.reduce((total, call) => total + call.count, 0) ?? 0;
  const isLive = link === 'live' && live?.online;
  return <section className="bd-now" aria-labelledby="bd-now-title">
    <header><h2 id="bd-now-title">Agora</h2><span role="status" className={`bd-status ${isLive ? 'is-good' : ''}`}><span aria-hidden="true" />{status(live, link)}</span></header>
    {state ? <>
      <dl>
        <Stat label="Membros">{count(state.members)}</Stat>
        <Stat label="Em call">{count(inCall)}</Stat>
        <Stat label="Conversaram hoje">{count(state.today.active)}</Stat>
        <Stat label="Mensagens hoje">{count(state.today.messages)}</Stat>
        <Stat label="Tempo em call hoje">{voice(state.today.voiceMs)}</Stat>
        <Stat label="Entraram hoje">{count(state.today.joins)}</Stat>
        <Stat label="Saíram hoje">{count(state.today.leaves)}</Stat>
        {state.ticketsOpen !== undefined && <Stat label="Tickets abertos">{count(state.ticketsOpen)}</Stat>}
        {state.coins !== undefined && <Stat label={`Total de ${state.currency ?? 'moedas'}`}>{count(state.coins)}</Stat>}
        {live.online && state.ping >= 0 && <Stat label="Resposta do bot">{count(state.ping)} ms</Stat>}
      </dl>
      {state.calls.length ? <ul className="bd-calls">
        {[...state.calls].sort((a, b) => b.count - a.count).map((call) => <li key={call.id}><Volume2 aria-hidden="true" /><strong>{call.name}</strong><b>{call.count}</b>
          <span>{call.people.join(', ')}{call.count > call.people.length && ` e mais ${call.count - call.people.length}`}</span></li>)}
      </ul> : <p className="bd-quiet">Ninguém em call.</p>}
    </> : live && <p className="bd-quiet">{live.online
      ? 'Este bot ainda não envia os números ao vivo. Se ele acabou de ligar, espere um minuto; se não, a versão dele é antiga.'
      : 'Os números aparecem quando o bot voltar a dar sinal.'}</p>}
  </section>;
}
