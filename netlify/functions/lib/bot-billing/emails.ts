/** E-mails da assinatura do bot. A confirmação de pagamento já é enviada pelo PaymentService. */

import { getNotificationService } from '../payments/application/NotificationService';
import { siteUrl } from '../payments/config';
import { formatMoney } from '../payments/domain/money';
import type { RenderedEmail } from '../payments/email/templates';
import { button, detailsTable, escapeHtml, paragraph, renderLayout, renderText } from '../payments/email/templates/layout';
import type { Contract } from './store';

type Notice = 'due' | 'past-due' | 'suspended' | 'charge-failed' | 'cancelled' | 'auto-renew-off';

const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '-';

function render(notice: Notice, contract: Contract, amountCents: number, graceEndsAt: string | null): RenderedEmail {
  const auto = Boolean(contract.providerSubscriptionId);
  const trial = contract.status === 'TRIAL';
  const [title, text] = {
    due: trial
      ? ['Seu teste grátis está acabando', `O teste termina em ${day(contract.periodEnd)}. Assine até lá para o bot continuar no servidor.`]
      : auto
        ? ['Sua assinatura será renovada', `A renovação será cobrada no cartão em ${day(contract.periodEnd)}.`]
        : ['Sua assinatura vence em breve', `O período pago termina em ${day(contract.periodEnd)}. Renove para o bot continuar no servidor.`],
    'past-due': ['Sua assinatura venceu', `Não recebemos o pagamento da renovação. O bot continua funcionando até ${day(graceEndsAt)}; depois disso ele é suspenso.`],
    suspended: ['Seu bot foi suspenso', 'A assinatura está sem pagamento e o bot parou de atender. As configurações ficam guardadas: ao pagar, tudo volta como estava.'],
    'charge-failed': ['Não conseguimos cobrar o seu cartão', 'A renovação foi recusada pelo banco. Você pode pagar com Pix ou outro cartão pela página da assinatura.'],
    cancelled: ['Sua assinatura foi encerrada', 'O bot parou de atender neste servidor. As configurações ficam guardadas e voltam se você assinar de novo.'],
    'auto-renew-off': ['A renovação automática foi desligada', `O provedor de pagamento encerrou a cobrança no cartão. O período já pago vale até ${day(contract.periodEnd)}.`],
  }[notice];
  const rows = [
    ...(contract.guildName ? [{ label: 'Servidor', value: contract.guildName }] : []),
    ...(notice === 'cancelled' ? [] : [{ label: contract.interval === 'year' ? 'Valor por ano' : 'Valor por mês', value: formatMoney(amountCents) }]),
  ];
  const url = `${siteUrl()}/my-bots`;
  return {
    subject: contract.guildName ? `${title} - ${contract.guildName}` : title,
    html: renderLayout({ title, preheader: text, body: paragraph(escapeHtml(text)) + detailsTable(rows) + button('Ver assinatura', url) }),
    text: renderText([title, text, ...rows.map((row) => `${row.label}: ${row.value}`), url]),
  };
}

/** `event` identifica o acontecimento: o mesmo aviso nunca sai duas vezes. */
export async function notifyContract(
  notice: Notice, contract: Contract, event: string, amountCents: number, graceEndsAt: string | null = null,
): Promise<void> {
  await getNotificationService().notify({
    dedupeKey: `bot-contract:${contract.id}:${notice}:${event}`,
    template: `bot-${notice}`,
    recipient: contract.userEmail,
    email: render(notice, contract, amountCents, graceEndsAt),
  });
}
