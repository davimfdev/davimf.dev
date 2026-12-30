import type { ComponentType } from 'react';
import type { DashboardContext } from './dashboardContext';
import { HelpDesk } from './HelpDesk';
import { OwnVip } from './OwnVip';
import { PixKeys } from './PixKeys';
import type { MemberPage } from './types';

/** O que se abre sem acesso à configuração do servidor. As chaves são os ids das seções. */
export const memberPages: Record<MemberPage, {
  who: string; action: string; group: string; title: string; intro: string; Page: ComponentType<Pick<DashboardContext, 'runAction'>>;
}> = {
  pix: { who: 'Vendedor', action: 'Configurar meu Pix', group: 'Vendas', title: 'Pix', intro: 'As chaves que você usa nas cobranças e nos orçamentos.', Page: PixKeys },
  'my-vip': { who: 'VIP', action: 'Configurar meu VIP', group: 'Comunidade', title: 'Meu VIP', intro: 'Sua call, seu cargo e quem você convidou.', Page: OwnVip },
  helpdesk: { who: 'Atendente', action: 'Atender tickets', group: 'Serviços', title: 'Central de tickets', intro: 'Os atendimentos abertos das suas equipes.', Page: HelpDesk },
};
