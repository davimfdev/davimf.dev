import { Wand2 } from 'lucide-react';
import { ActionButton } from '../BotActions';
import { ConfigCard } from '../ConfigCard';
import { configFields } from './fields';

export function ChannelsSection() {
  return <>
    <section className="bd-editor" aria-label="Setup rápido de logs">
      <header><div><h2>Setup rápido</h2><small>O bot cria as categorias e um canal privado para cada log que ainda não tem canal. O que já está configurado não muda.</small></div></header>
      <ActionButton kind="logs-quick-setup" icon={<Wand2 />} reload confirm="Criar no Discord um canal para cada log que ainda não tem?">Criar canais de log</ActionButton>
    </section>
    <ConfigCard title="Servidor" fields={configFields.logsServer} />
    <ConfigCard title="Equipe e serviços" fields={configFields.logsStaff} />
    <ConfigCard title="Facção" fields={configFields.logsFaction} />
  </>;
}
