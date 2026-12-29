import { useState } from 'react';
import { BotOffline } from '../BotOffline';
import { CommandList } from '../CommandForm';
import { useDashboardContext } from '../dashboardContext';
import { useBotCommands } from '../useBotScreen';

/** Tudo que o bot faz por comando, sem sair do painel. */
export function CommandsSection() {
  const { data } = useDashboardContext();
  const { commands, error, retry } = useBotCommands();
  const [query, setQuery] = useState('');
  if (!data.info?.online) return <BotOffline what="usar os comandos" />;
  const words = query.toLowerCase().replace('/', '').trim();
  const found = commands?.filter(({ name, description }) => `${name} ${description}`.toLowerCase().includes(words));
  return <section className="bd-editor">
    <header><div><h2>Comandos do bot</h2><small>São os mesmos do Discord: valem as suas permissões no servidor e tudo entra nos logs.</small></div></header>
    <div className="bd-editor-body">
      <div className="bd-field"><input type="search" aria-label="Buscar comando" placeholder="Buscar comando" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
      {error ? <p role="alert">{error} <button type="button" className="bd-link" onClick={() => void retry()}>Tentar de novo</button></p>
        : !found ? <p role="status">Carregando os comandos…</p>
        : !found.length ? <p>Nenhum comando encontrado.</p>
        : <CommandList commands={found} />}
    </div>
  </section>;
}
