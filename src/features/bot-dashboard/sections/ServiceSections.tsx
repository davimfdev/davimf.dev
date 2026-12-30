import { PublishPanel } from '../BotActions';
import { CollectionEditor } from '../CollectionEditor';
import { ConfigCard } from '../ConfigCard';
import { useDashboardContext } from '../dashboardContext';
import { ImageControl } from '../ImageControl';
import { configFields } from './fields';

export function TicketsSection() {
  const { data } = useDashboardContext();
  const hasCategories = (data.collections.ticketCategories ?? []).length > 0;
  return <>
    <CollectionEditor collection="ticket-categories" title="Categorias de tickets" limit={25} description="Cada uma vira uma opção no painel de atendimento." empty="Nenhuma categoria. Crie ao menos uma para abrir o atendimento."
      itemTitle={(item) => [item.emoji, item.name].filter(Boolean).join(' ')} itemDetail={(item) => String(item.description ?? '')} />
    <ConfigCard title="Mensagem do painel" description="O texto que fica acima do menu de categorias." fields={configFields.ticketPanel}>
      <ImageControl label="Imagens do painel" kind="ticket-images" settingKey="ticket:panel-images" max={4} />
    </ConfigCard>
    <CollectionEditor collection="ticket-states" title="Estados do atendimento" limit={10} description="As colunas do quadro da central." empty="Usando os de sempre: Novo, Em atendimento e Aguardando cliente. Ao criar o primeiro, só os seus valem."
      itemTitle={(item) => String(item.name)} />
    <CollectionEditor collection="ticket-tags" title="Etiquetas" limit={25} description="Para separar e filtrar os tickets na central." empty="Nenhuma etiqueta." itemTitle={(item) => String(item.name)} />
    <CollectionEditor collection="ticket-replies" title="Respostas prontas" limit={25} description="Ficam na central e no botão Gerenciar do ticket." empty="Nenhuma resposta pronta."
      itemTitle={(item) => String(item.title)} itemDetail={(item) => String(item.body).slice(0, 120)} />
    <ConfigCard title="Prazos" fields={configFields.ticketAlerts} />
    <ConfigCard title="Extras da central" fields={configFields.ticketExtras} />
    <ConfigCard title="Tickets parados" fields={configFields.tickets} />
    {hasCategories && <section className="bd-editor" aria-label="Painel de atendimento">
      <PublishPanel kind="ticket-panel" label="Publicar o painel de atendimento" description="A mensagem em que os membros escolhem a categoria e abrem o ticket. Publique de novo depois de mudar as categorias, a mensagem ou as imagens." />
    </section>}
  </>;
}

export function ActionsSection() {
  return <>
    <ConfigCard title="Canais" fields={configFields.actions} />
    <CollectionEditor collection="action-types" title="Tipos de ação" empty="Nenhum tipo de ação." itemTitle={(item) => String(item.name)}
      itemDetail={(item) => `${item.category === 'GRANDE' ? 'Grande' : 'Pequena'} · ${item.min_contingent} a ${Number(item.max_contingent) || '∞'} pessoas · R$ ${Number(item.dirty_money).toLocaleString('pt-BR')}`} />
    <section className="bd-editor" aria-label="Painel de ações">
      <PublishPanel kind="actions-panel" label="Publicar o painel de ações" description="Onde a gerência registra e edita as ações." />
    </section>
  </>;
}

export function FactionSection() {
  return <>
    <ConfigCard title="Quem pode usar cada área" description="Administradores do servidor sempre podem. Sem ninguém na lista, só eles." fields={configFields.permissions} />
    <ConfigCard title="Farm" fields={configFields.farm} />
    <ConfigCard title="Financeiro" fields={configFields.finance} />
    <section className="bd-editor" aria-labelledby="faction-panels-title">
      <header><div><h2 id="faction-panels-title">Painéis</h2><small>O bot publica a mensagem no canal que você escolher.</small></div></header>
      <PublishPanel kind="hierarchy-panel" label="Hierarquia" description="A cadeia de comando, atualizada sozinha quando os cargos mudam." />
      <PublishPanel kind="recruit-panel" label="Recrutamento" description="Onde os membros pedem para entrar." note />
      <PublishPanel kind="finance-panel" label="Financeiro" description="O caixa da facção, com os botões de depósito e saque." />
    </section>
  </>;
}
