import type { ReactNode } from 'react';
import {
  Activity, ArchiveRestore, BadgeCheck, BarChart3, Bot, Brain, Coins, Contact, Crown, Gavel, Gem, HandCoins, Headset, LayoutDashboard, LayoutTemplate, Package, PartyPopper, Percent, Plug, Puzzle, QrCode, Receipt, ShieldAlert, ShieldCheck, ShoppingCart, Smile, Star, Swords, Tags, Terminal, Ticket, TrendingUp, Users, Users2, UserSearch, Workflow,
  type LucideIcon,
} from 'lucide-react';
import { CommissionsSection } from '../Commissions';
import { CustomersSection } from '../Customers';
import { useDashboardContext } from '../dashboardContext';
import { BackupsSection } from '../Backups';
import { HelpDeskSection } from '../HelpDesk';
import { IntegrationsSection } from '../Integrations';
import { MonetizationSection } from '../Monetization';
import { OrdersSection } from '../Orders';
import { AutomationsSection } from '../Automations';
import { OwnVipSection } from '../OwnVip';
import { PixSection } from '../PixKeys';
import { ProductsSection } from '../Products';
import { RevenueSection } from '../Revenue';
import { StoreSection } from '../Store';
import { TemplatesSection } from '../Templates';
import { BotSection } from './BotSection';
import { ChannelsSection } from './ChannelsSection';
import { CommunitySection, EconomySection, EventsSection, LevelsSection, QuizSection, SelfRolesSection, VipSection } from './CommunitySections';
import { CommandsSection } from './CommandsSection';
import { moduleFields } from './fields';
import { MembersSection } from './MembersSection';
import { ModerationSection } from './ModerationSection';
import { ModulesSection } from './ModulesSection';
import { OverviewSection } from './OverviewSection';
import { RolesSection } from './RolesSection';
import { SecurityCenterSection } from './SecurityCenterSection';
import { SecuritySection } from './SecuritySection';
import { ActionsSection, FactionSection, TicketsSection } from './ServiceSections';
import { VerificationSection } from './VerificationSection';
import { WelcomeSection } from './WelcomeSection';

export type DashboardSection = {
  id: string;
  label: string;
  /** Uma frase no topo da página; sem ela a seção cuida do próprio cabeçalho. */
  intro?: string;
  group: string;
  icon: LucideIcon;
  element: ReactNode;
  module?: string;
  supportOnly?: boolean;
};

/** Uma entrada por página: daqui saem o menu e as rotas. */
export const dashboardSections: DashboardSection[] = [
  { id: 'overview', label: 'Visão geral', group: 'Geral', icon: LayoutDashboard, element: <OverviewSection /> },
  { id: 'templates', label: 'Modelos', intro: 'Monte canais, cargos e configurações de uma vez, com tudo à vista antes.', group: 'Geral', icon: LayoutTemplate, element: <TemplatesSection /> },
  { id: 'members', label: 'Membros', intro: 'XP, economia, tempo em call e ações em cada pessoa.', group: 'Geral', icon: UserSearch, element: <MembersSection /> },
  { id: 'commands', label: 'Comandos', intro: 'Tudo que o bot faz no Discord, direto daqui.', group: 'Geral', icon: Terminal, element: <CommandsSection /> },
  { id: 'bot', label: 'Bot', intro: 'A cara do bot no seu servidor.', group: 'Geral', icon: Bot, element: <BotSection /> },
  { id: 'channels', label: 'Canais e logs', intro: 'Escolha onde o bot registra o que acontece.', group: 'Geral', icon: Activity, element: <ChannelsSection /> },
  { id: 'roles', label: 'Cargos e acessos', intro: 'Diga ao bot qual cargo faz o quê e quem mais pode configurar.', group: 'Geral', icon: Users, element: <RolesSection /> },
  { id: 'modules', label: 'Módulos', intro: 'Ligue e desligue partes inteiras do bot.', group: 'Geral', icon: Puzzle, element: <ModulesSection />, supportOnly: true },
  { id: 'moderation', label: 'Moderação', intro: 'Regras de avisos e punições.', group: 'Proteção', icon: Gavel, element: <ModerationSection /> },
  { id: 'security-center', label: 'Central de segurança', intro: 'O que as proteções encontraram e o que espera uma decisão sua.', group: 'Proteção', icon: ShieldAlert, element: <SecurityCenterSection /> },
  { id: 'security', label: 'Segurança', intro: 'Proteções automáticas contra spam, invasões e contas roubadas.', group: 'Proteção', icon: ShieldCheck, element: <SecuritySection /> },
  { id: 'verification', label: 'Verificação', intro: 'O que uma pessoa precisa fazer para entrar.', group: 'Proteção', icon: BadgeCheck, element: <VerificationSection /> },
  { id: 'backups', label: 'Backups', intro: 'Cópias da estrutura do servidor, para voltar atrás depois de um erro ou de um ataque.', group: 'Proteção', icon: ArchiveRestore, element: <BackupsSection />, module: 'Backup' },
  { id: 'welcome', label: 'Boas-vindas', intro: 'O que o bot diz quando alguém chega ou sai.', group: 'Comunidade', icon: Smile, element: <WelcomeSection /> },
  { id: 'self-roles', label: 'Auto-cargos', intro: 'Painéis para os membros escolherem os próprios cargos.', group: 'Comunidade', icon: Tags, element: <SelfRolesSection /> },
  { id: 'levels', label: 'Níveis', intro: 'XP por conversa e por tempo em call.', group: 'Comunidade', icon: TrendingUp, element: <LevelsSection /> },
  { id: 'economy', label: 'Economia e loja', intro: 'A moeda do servidor e o que dá para comprar com ela.', group: 'Comunidade', icon: Coins, element: <EconomySection /> },
  { id: 'vip', label: 'VIP', intro: 'Planos com bônus, cargo e call própria.', group: 'Comunidade', icon: Crown, element: <VipSection /> },
  { id: 'my-vip', label: 'Meu VIP', intro: 'Sua call, seu cargo e quem você convidou.', group: 'Comunidade', icon: Gem, element: <OwnVipSection /> },
  { id: 'events', label: 'Eventos', intro: 'Desafios que aparecem sozinhos no chat.', group: 'Comunidade', icon: PartyPopper, element: <EventsSection /> },
  { id: 'community', label: 'Calls e destaques', intro: 'Call temporária, sugestões, aniversários e starboard.', group: 'Comunidade', icon: Star, element: <CommunitySection /> },
  { id: 'fun', label: 'Quiz', intro: 'As perguntas do seu servidor.', group: 'Comunidade', icon: Brain, element: <QuizSection /> },
  { id: 'helpdesk', label: 'Central de tickets', intro: 'Os atendimentos abertos das suas equipes.', group: 'Serviços', icon: Headset, element: <HelpDeskSection />, module: 'Tickets' },
  { id: 'tickets', label: 'Tickets', intro: 'O atendimento por canal privado.', group: 'Serviços', icon: Ticket, element: <TicketsSection />, module: 'Tickets' },
  { id: 'products', label: 'Produtos', intro: 'O que vai nos orçamentos e na loja automática.', group: 'Serviços', icon: Package, element: <ProductsSection />, module: 'Sales' },
  { id: 'store', label: 'Loja', intro: 'Seus produtos à venda no Discord, com pagamento e entrega automáticos.', group: 'Serviços', icon: ShoppingCart, element: <StoreSection />, module: 'Sales' },
  { id: 'orders', label: 'Pedidos', intro: 'O pagamento e a entrega de cada venda, com devolução e entrega à mão.', group: 'Serviços', icon: Receipt, element: <OrdersSection />, module: 'Sales' },
  { id: 'customers', label: 'Clientes', intro: 'Quem já comprou, quanto gastou e como falar com a pessoa.', group: 'Serviços', icon: Contact, element: <CustomersSection />, module: 'Sales' },
  { id: 'commissions', label: 'Comissões', intro: 'Quanto cada vendedor ganhou e o que falta pagar.', group: 'Serviços', icon: Percent, element: <CommissionsSection />, module: 'Sales' },
  { id: 'monetization', label: 'Monetização', intro: 'VIPs, cargos e moedas que a loja vende e o bot entrega sozinho.', group: 'Serviços', icon: HandCoins, element: <MonetizationSection />, module: 'Sales' },
  { id: 'revenue', label: 'Faturamento', intro: 'Quanto o servidor vendeu, quanto sobrou e o que mais sai.', group: 'Serviços', icon: BarChart3, element: <RevenueSection />, module: 'Sales' },
  { id: 'pix', label: 'Pix', intro: 'As chaves que cada vendedor usa nas cobranças e nos orçamentos.', group: 'Serviços', icon: QrCode, element: <PixSection />, module: 'Sales' },
  { id: 'faction', label: 'Facção', intro: 'Permissões, farm, financeiro e painéis da facção.', group: 'Serviços', icon: Users2, element: <FactionSection />, module: 'Facs' },
  { id: 'actions', label: 'Ações', intro: 'Os tipos de ação e onde elas são escaladas.', group: 'Serviços', icon: Swords, element: <ActionsSection />, module: 'Facs' },
  { id: 'integrations', label: 'Integrações', intro: 'Ligue o bot ao seu servidor FiveM, site, n8n ou outro sistema.', group: 'Serviços', icon: Plug, element: <IntegrationsSection />, module: 'Integrations' },
  { id: 'automations', label: 'Automações', intro: 'Quando algo acontecer, o bot confere as condições e age sozinho.', group: 'Serviços', icon: Workflow, element: <AutomationsSection />, module: 'Automation' },
];

/** Cabeçalho da página e o aviso quando ela não está disponível neste servidor. */
export function SectionPage({ section }: { section: DashboardSection }) {
  const { data, moduleOn } = useDashboardContext();
  if (!section.intro) return <>{section.element}</>;
  const blocked = section.supportOnly && data.guild.accessLevel !== 'support' ? 'Só o suporte global liga e desliga módulos.'
    : section.module && !moduleOn(section.module) ? `O módulo ${moduleFields.find(({ key }) => key === section.module)?.label} está desligado neste servidor. ${data.config.subscription_status ? 'Adicione-o na sua assinatura, em davimf.dev/my-bots.' : 'Fale com o suporte para ligar.'}` : null;
  return <div className="bd-section">
    <header className="bd-page-header"><div><p>{section.group}</p><h1>{section.label}</h1><span>{section.intro}</span></div></header>
    {blocked ? <p className="bd-guidance">{blocked}</p> : section.element}
  </div>;
}
