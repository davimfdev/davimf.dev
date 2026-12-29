import { Eye, EyeOff } from 'lucide-react';
import { ActionButton, PublishPanel } from '../BotActions';
import { CollectionEditor } from '../CollectionEditor';
import { ConfigCard } from '../ConfigCard';
import { useDashboardContext } from '../dashboardContext';
import { configFields } from './fields';

export function VerificationSection() {
  const { runAction } = useDashboardContext();
  return <>
    <ConfigCard title="Entrada no servidor" fields={configFields.verification}
      afterSave={async (changes) => ('sec:verify' in changes ? runAction(changes['sec:verify'] ? 'verify-hide' : 'verify-reopen') : undefined)}>
      <PublishPanel kind="verify-panel" label="Publicar o painel" description="A mensagem com o botão Verificar, no canal que quem entra consegue ver." />
      <ActionButton kind="verify-hide" icon={<EyeOff />} confirm="Esconder os canais de quem não tem o cargo Membro?">Esconder canais agora</ActionButton>
      <ActionButton kind="verify-reopen" icon={<Eye />} confirm="Reabrir para todos os canais que a verificação escondeu?">Reabrir canais</ActionButton>
    </ConfigCard>
    <CollectionEditor collection="verification-questions" title="Perguntas" limit={5} description="Aparecem no formulário ao clicar em Verificar. Sem perguntas, o botão libera na hora."
      empty="Nenhuma pergunta: o botão Verificar libera sem formulário." itemTitle={(item) => String(item.prompt)} />
  </>;
}
