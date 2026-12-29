import { PublishPanel } from '../BotActions';
import { ConfigCard } from '../ConfigCard';
import { useDashboardContext } from '../dashboardContext';
import { configFields } from './fields';

export function SecuritySection() {
  const { configMap, runAction } = useDashboardContext();
  return <>
    <ConfigCard title="AutoMod" fields={configFields.automod} afterSave={() => runAction('automod-sync')} />
    <ConfigCard title="Verificação de conteúdo (IA)" fields={configFields.content}
      description="Precisa do AutoMod ligado. O balão verifica os textos e a foto, as imagens anexadas (vídeos e links não). O que for flagrado é apagado e conta como violação. Textos e imagens são enviados à OpenAI para análise." />
    <ConfigCard title="Anti-raid" fields={configFields.antiraid} />
    <ConfigCard title="Anti-nuke" description="Só funciona contra quem está abaixo do cargo do bot. Mantenha o cargo dele no topo." fields={configFields.antinuke} />
    <ConfigCard title="Anti-spam" fields={configFields.antispam}>
      <PublishPanel kind="antispam-panel" label="Publicar o aviso no canal" description="Avisa os membros de verdade para não escreverem ali." defaultChannel={String(configMap('channels')['anti-spam'] ?? '')} />
    </ConfigCard>
  </>;
}
