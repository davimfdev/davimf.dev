import { PublishPanel } from '../BotActions';
import { CollectionEditor } from '../CollectionEditor';
import { ConfigCard } from '../ConfigCard';
import { useDashboardContext } from '../dashboardContext';
import { configFields } from './fields';

const number = (value: unknown) => Number(value).toLocaleString('pt-BR');
const days = (seconds: number) => {
  const [size, name] = seconds % 86400 === 0 ? [86400, 'dia'] : seconds % 3600 === 0 ? [3600, 'hora'] : [60, 'minuto'];
  const amount = Math.round(seconds / Number(size));
  return `${amount} ${name}${amount === 1 ? '' : 's'}`;
};
const useRoleName = () => {
  const { roles } = useDashboardContext();
  return (id: unknown) => roles.find((role) => role.id === String(id))?.name ?? 'cargo apagado';
};

export function SelfRolesSection() {
  return <CollectionEditor collection="self-roles" title="Painéis" limit={8} description="Monte o painel, salve e publique em um canal. Depois de mudar os cargos, publique de novo."
    empty="Nenhum painel. Crie o primeiro para os membros escolherem os próprios cargos." itemTitle={(item) => String(item.title)}
    itemDetail={(item) => `${(item.role_ids as unknown[] | undefined)?.length ?? 0} cargos · ${item.style === 'menu' ? 'menu' : 'botões'}${item.unique_choice ? ' · só um por pessoa' : ''}`}>
    {(item) => <PublishPanel kind="self-role-panel" label="Publicar" defaultChannel={String(item.channel_id ?? '')} payload={{ panelId: String(item.id) }} />}
  </CollectionEditor>;
}

export function LevelsSection() {
  const roleName = useRoleName();
  return <>
    <ConfigCard title="XP e níveis" fields={configFields.levels} />
    <CollectionEditor collection="level-rewards" title="Cargos por nível" limit={25} description="Quem chega ao nível ganha o cargo." empty="Nenhum cargo por nível."
      itemTitle={(item) => `Nível ${item.level}`} itemDetail={(item) => roleName(item.role_id)} />
    <ConfigCard title="Tempo em call" fields={configFields.voiceTime}
      description="Por padrão só contam os canais que todos podem ver e entrar. O canal vale mais que a categoria, e excluir vale mais que incluir." />
  </>;
}

export function EconomySection() {
  const { data, configMap } = useDashboardContext();
  const roleName = useRoleName();
  const undelivered = (data.collections.shopItems ?? []).some((item) => (item as { type?: string }).type === 'CUSTOM') && !configMap('channels')['log-loja'];
  return <>
    <ConfigCard title="Moeda e ganhos" fields={configFields.economy} />
    <CollectionEditor collection="shop-items" title="Loja" limit={25} empty="A loja está vazia." itemTitle={(item) => String(item.name)}
      description={undelivered ? 'Atenção: há itens que a equipe precisa entregar e o log da Loja está sem canal. Escolha um em Canais e logs.' : 'O que os membros compram no /economia loja.'}
      itemDetail={(item) => [
        `${number(item.price)} moedas`,
        item.type === 'CUSTOM' ? 'a equipe entrega' : roleName(item.role_id),
        item.duration_s ? days(Number(item.duration_s)) : null,
        item.stock ? `estoque ${number(item.stock)}` : null,
      ].filter(Boolean).join(' · ')} />
  </>;
}

export function VipSection() {
  return <CollectionEditor collection="vip-plans" title="Planos" limit={25} description="Entregue um plano a alguém com /vip conceder." empty="Nenhum plano de VIP."
    itemTitle={(item) => String(item.name)}
    itemDetail={(item) => [
      `+${item.xp_bonus_pct}% XP`, `+${item.eco_bonus_pct}% moedas`,
      item.default_duration_minutes ? days(Number(item.default_duration_minutes) * 60) : 'permanente', item.has_call ? 'com call' : null,
    ].filter(Boolean).join(' · ')} />;
}

export function EventsSection() {
  return <ConfigCard title="Desafios no chat" fields={configFields.events} />;
}

export function CommunitySection() {
  return <>
    <ConfigCard title="Call temporária" fields={configFields.tempCall} />
    <ConfigCard title="Sugestões" fields={configFields.suggestions} />
    <ConfigCard title="Aniversários" fields={configFields.birthdays} />
    <ConfigCard title="Starboard" fields={configFields.starboard} />
  </>;
}

export function QuizSection() {
  return <CollectionEditor collection="quiz" title="Perguntas" description="Usadas no /quiz deste servidor." empty="Nenhuma pergunta criada."
    itemTitle={(item) => String(item.question)} itemDetail={(item) => `Certa: ${item.correct}`} />;
}
