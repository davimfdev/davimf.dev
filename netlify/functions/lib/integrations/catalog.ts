/** O que uma integração pode fazer. Os nomes são os mesmos que o bot confere de novo (IntegrationApi.OPERATIONS). */
export const SCOPES = {
  'guild:read': 'Ver os dados do servidor',
  'members:read': 'Buscar membros',
  'roles:read': 'Listar cargos',
  'roles:write': 'Dar e tirar os cargos liberados',
  'messages:write': 'Enviar mensagens nos canais liberados',
  'xp:read': 'Ver XP e nível',
  'xp:write': 'Dar e tirar XP',
  'economy:read': 'Ver saldo',
  'economy:write': 'Dar e tirar dinheiro da economia',
  'charges:read': 'Consultar as cobranças que ela criou',
  'charges:write': 'Criar cobranças',
  'tickets:read': 'Consultar tickets',
  'tickets:write': 'Abrir tickets',
} as const;
export type Scope = keyof typeof SCOPES;

/** O que um webhook pode receber; `ping` é só o teste do dashboard. */
export const EVENTS = {
  'member.joined': 'Membro entrou',
  'member.left': 'Membro saiu',
  'member.level_up': 'Membro subiu de nível',
  'ticket.opened': 'Ticket aberto',
  'ticket.closed': 'Ticket fechado',
  'payment.confirmed': 'Pagamento confirmado',
  'vip.granted': 'VIP concedido',
  'vip.expired': 'VIP venceu',
  'vip.revoked': 'VIP retirado antes do prazo',
} as const;

/** Sem isto a API responde 404: publicar o site não a expõe. */
export const apiEnabled = () => process.env.INTEGRATIONS_API_ENABLED === 'true';
