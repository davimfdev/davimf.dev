/**
 * Rotina periódica das assinaturas: vencimentos, tolerância, suspensão, lembretes e conciliação.
 *
 * Cada passo é um UPDATE condicional ou uma operação idempotente, então rodar duas vezes (ou em dois processos)
 * não duplica nada. Um passo que falha não impede os outros.
 */

import type { SqlRow } from '../db';
import { getPaymentService } from '../payments/application/PaymentService';
import { paymentsSql, str } from '../payments/infrastructure/db';
import { flushProviderCancels, reconcileAutoRenew, syncProviderAmounts } from './autoRenew';
import { dropAutoRenew, periodQuote } from './contracts';
import { notifyContract } from './emails';
import { blockUncontractedGuilds, syncPending } from './entitlements';
import { loadSettings, logEvent, withModules, type Contract } from './store';

const DAY = 86_400_000;

async function changed(rows: SqlRow[], event: string): Promise<Contract[]> {
  const contracts = await withModules(rows);
  for (const contract of contracts) await logEvent(paymentsSql, contract.id, 'system', event);
  return contracts;
}

const graceEnd = (contract: Contract, days: number) => new Date(Date.parse(contract.periodEnd ?? '') + days * DAY).toISOString();
const total = async (contract: Contract) => (await periodQuote(contract)).totalCents;

/** Pagamentos que o webhook não trouxe, e pagos cuja entrega falhou no meio. */
async function reconcilePayments(): Promise<void> {
  const payments = getPaymentService();
  const pending = await paymentsSql`
    SELECT p.id FROM payments p JOIN bot_contract_charges c ON c.order_id = p.order_id
     WHERE p.status IN ('PENDING','PROCESSING') AND p.provider_payment_id IS NOT NULL
       AND p.created_at BETWEEN now() - interval '10 days' AND now() - interval '2 minutes'
     ORDER BY p.created_at DESC LIMIT 50`;
  for (const row of pending) {
    await payments.reconcile(str(row.id), 'webhook').catch((error: Error) =>
      console.error(`[bot-billing] pagamento ${str(row.id)} não conciliado:`, error.message));
  }
  const undelivered = await paymentsSql`
    SELECT c.order_id FROM bot_contract_charges c JOIN payments p ON p.order_id = c.order_id AND p.status = 'PAID'
     WHERE c.applied_at IS NULL AND c.reversed_at IS NULL LIMIT 50`;
  for (const row of undelivered) {
    await payments.retryFulfillment(str(row.order_id)).catch((error: Error) =>
      console.error(`[bot-billing] pedido ${str(row.order_id)} pago e não entregue:`, error.message));
  }
}

async function removeScheduledModules(): Promise<void> {
  const rows = await paymentsSql`
    WITH gone AS (DELETE FROM bot_contract_modules WHERE remove_at <= now() RETURNING contract_id)
    UPDATE bot_contracts SET sync_pending = (guild_id IS NOT NULL), updated_at = now()
     WHERE id IN (SELECT contract_id FROM gone) RETURNING *`;
  await changed(rows, 'modules-expired');
}

/** Contrato de R$ 0 não tem o que pagar: renova sozinho. Inclui vencidos e suspensos, que não teriam como voltar. */
async function renewFree(): Promise<void> {
  const due = await withModules(await paymentsSql`
    SELECT * FROM bot_contracts WHERE status IN ('ACTIVE','PAST_DUE','SUSPENDED') AND NOT cancel_at_period_end AND period_end <= now()`);
  const free: string[] = [];
  for (const contract of due) if (await total(contract) === 0) free.push(contract.id);
  if (free.length === 0) return;
  const renewed = await changed(await paymentsSql`
    UPDATE bot_contracts c SET status = 'ACTIVE', period_start = n.at - n.span, period_end = n.at, sync_pending = (guild_id IS NOT NULL), updated_at = now()
      FROM (SELECT k.id, s.span, min(d) AS at FROM bot_contracts k,
              LATERAL (SELECT make_interval(months => CASE WHEN k.billing_interval = 'year' THEN 12 ELSE 1 END) AS span) s,
              LATERAL generate_series(k.period_end, now() + s.span, s.span) d
             WHERE k.id = ANY(${free}::uuid[]) AND d > now() GROUP BY k.id, s.span) n
     WHERE c.id = n.id AND c.period_end <= now() RETURNING c.*`, 'free-renewed');
  for (const contract of renewed) await dropAutoRenew(paymentsSql, contract.id);
}

async function advance(): Promise<void> {
  const { graceDays } = await loadSettings();

  const ended = await changed(await paymentsSql`
    UPDATE bot_contracts SET status = 'CANCELLED', sync_pending = (guild_id IS NOT NULL), updated_at = now()
     WHERE cancel_at_period_end AND status IN ('TRIAL','ACTIVE','PAST_DUE') AND period_end <= now() RETURNING *`, 'cancelled');
  for (const contract of ended) await notifyContract('cancelled', contract, str(contract.periodEnd), await total(contract));

  await renewFree();

  // A recorrência cobra no dia do vencimento e pode levar horas: um dia antes de tratar como atraso.
  const late = await changed(await paymentsSql`
    UPDATE bot_contracts SET status = 'PAST_DUE', updated_at = now()
     WHERE status = 'ACTIVE' AND period_end + CASE WHEN provider_subscription_id IS NULL THEN interval '0' ELSE interval '1 day' END <= now()
     RETURNING *`, 'past-due');
  if (graceDays > 0) {
    for (const contract of late) await notifyContract('past-due', contract, str(contract.periodEnd), await total(contract), graceEnd(contract, graceDays));
  }

  // O teste grátis não tem tolerância. Quem ainda não venceu a tolerância continua atendido.
  const suspended = await changed(await paymentsSql`
    UPDATE bot_contracts SET status = 'SUSPENDED', sync_pending = (guild_id IS NOT NULL), updated_at = now()
     WHERE (status = 'TRIAL' AND period_end <= now())
        OR (status = 'PAST_DUE' AND period_end + make_interval(days => ${graceDays}::int) <= now())
     RETURNING *`, 'suspended');
  for (const contract of suspended) {
    await dropAutoRenew(paymentsSql, contract.id);
    await notifyContract('suspended', contract, str(contract.periodEnd), await total(contract));
  }
}

async function remind(): Promise<void> {
  const { reminderDays } = await loadSettings();
  const due = await withModules(await paymentsSql`
    SELECT * FROM bot_contracts WHERE status IN ('TRIAL','ACTIVE') AND NOT cancel_at_period_end
       AND period_end > now() AND period_end <= now() + make_interval(days => ${reminderDays}::int)`);
  for (const contract of due) {
    const amountCents = await total(contract);
    if (amountCents > 0 || contract.status === 'TRIAL') await notifyContract('due', contract, str(contract.periodEnd), amountCents);
  }
}

const STEPS: Array<[string, () => Promise<void>]> = [
  // Antes de vencer qualquer coisa: um pagamento já feito não pode virar suspensão.
  ['conciliação', reconcilePayments],
  ['renovação automática', () => reconcileAutoRenew(getPaymentService())],
  ['módulos removidos', removeScheduledModules],
  ['vencimentos', advance],
  ['lembretes', remind],
  ['cancelamentos no provedor', flushProviderCancels],
  ['valor das recorrências', syncProviderAmounts],
  ['servidores sem contrato', blockUncontractedGuilds],
  ['banco do bot', () => syncPending()],
];

/** Devolve os passos que falharam. */
export async function runBillingJob(): Promise<string[]> {
  const failed: string[] = [];
  for (const [name, step] of STEPS) {
    try {
      await step();
    } catch (error) {
      failed.push(name);
      console.error(`[bot-billing] rotina "${name}" falhou:`, (error as Error).message);
    }
  }
  return failed;
}

const EVERY_MS = 10 * 60_000;

/** Liga a rotina neste processo. A próxima só é marcada quando a anterior termina. */
export function startBillingJob(): void {
  const next = (delay: number) => setTimeout(() => void runBillingJob().finally(() => next(EVERY_MS)), delay).unref();
  next(30_000);
}
