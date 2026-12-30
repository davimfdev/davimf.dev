import type { HostedBot } from './api';

export function hostedBotStatus(bot: Pick<HostedBot, 'enabled' | 'status' | 'statusFresh' | 'billingSuspended'>): { label: string; good: boolean } {
  if (!bot.enabled) return { label: 'Suspenso', good: false };
  if (bot.billingSuspended) return { label: 'Sem pagamento', good: false };
  if (!bot.status) return { label: 'Aguardando a instalação', good: false };
  if (!bot.statusFresh) return { label: 'Instalação sem resposta', good: false };
  if (bot.status === 'online') return { label: 'Online', good: true };
  return { label: bot.status === 'error' ? 'Com erro' : 'Conectando', good: false };
}
