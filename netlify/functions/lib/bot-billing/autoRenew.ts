/**
 * Renovação automática no cartão, com a recorrência (preapproval) do provedor.
 *
 * Ligar NÃO cobra nada: a primeira cobrança é no vencimento. O período só é estendido quando o provedor confirma a
 * cobrança; a recorrência estar "autorizada" não conta como pagamento.
 */

import type { PaymentService } from '../payments/application/PaymentService';
import { siteUrl } from '../payments/config';
import { ConflictError } from '../payments/domain/errors';
import type { SubscriptionStatus } from '../payments/domain/types';
import { paymentsSql, str } from '../payments/infrastructure/db';
import type { Payer, ProviderSubscriptionCharge } from '../payments/providers/PaymentProvider';
import { getPaymentProvider } from '../payments/providers/registry';
import { createCharge, dropAutoRenew, periodQuote } from './contracts';
import { billingTx } from './db';
import { notifyContract } from './emails';
import { MIN_CHARGE_CENTS } from './pricing';
import { lockContract, logEvent, requireContract, withModules, type Contract } from './store';

export async function enableAutoRenew(
  contractId: string, userId: string, input: { cardToken: string; payer: Payer; key: string; legalVersion: string },
): Promise<void> {
  const contract = await requireContract(contractId, userId);
  if ((contract.status !== 'ACTIVE' && contract.status !== 'TRIAL') || contract.cancelAtPeriodEnd || !contract.periodEnd) {
    throw new ConflictError('A renovação automática precisa de uma assinatura em dia.', 'CONTRACT_NOT_ACTIVE');
  }
  if (contract.providerSubscriptionId) throw new ConflictError('A renovação automática já está ligada.', 'AUTO_RENEW_ON');
  const { totalCents } = await periodQuote(contract);
  if (totalCents < MIN_CHARGE_CENTS) throw new ConflictError('O valor deste plano é baixo demais para cobrar.', 'AMOUNT_TOO_LOW');

  const created = await getPaymentProvider().createSubscription({
    reference: `BOT-${contract.id}`, amountCents: totalCents, currency: 'BRL', reason: 'Assinatura do bot',
    payer: input.payer, cardToken: input.cardToken,
    intervalUnit: 'months', intervalCount: contract.interval === 'year' ? 12 : 1,
    startDate: contract.periodEnd, backUrl: `${siteUrl()}/my-bots`, idempotencyKey: `bot-auto:${contract.id}:${input.key}`,
  });
  const id = created.providerSubscriptionId;
  const kept = await billingTx(async (tx) => {
    const locked = await lockContract(tx, contractId);
    // Outra aba ligou antes, ou a assinatura mudou enquanto o provedor respondia: esta recorrência não pode cobrar.
    const usable = created.status === 'ACTIVE' && !locked.cancelAtPeriodEnd && locked.periodEnd === contract.periodEnd
      && (locked.providerSubscriptionId === null || locked.providerSubscriptionId === id);
    if (usable) {
      await tx`UPDATE bot_contracts SET provider_subscription_id = ${id}, provider_amount_cents = ${totalCents},
                      provider_history = array_append(array_remove(provider_history, ${id}), ${id}), updated_at = now()
                WHERE id = ${contractId}`;
      await logEvent(tx, contractId, userId, 'auto-renew-on', { amountCents: totalCents, legalVersion: input.legalVersion });
    } else {
      await tx`UPDATE bot_contracts SET provider_cancel_ids = array_append(provider_cancel_ids, ${id}),
                      provider_history = array_append(provider_history, ${id}) WHERE id = ${contractId}`;
    }
    return usable;
  });
  if (!kept) {
    await flushProviderCancels();
    throw new ConflictError('O cartão não foi autorizado para a renovação automática. Nada foi cobrado.', 'AUTO_RENEW_REJECTED');
  }
}

export async function disableAutoRenew(contractId: string, userId: string): Promise<void> {
  await billingTx(async (tx) => {
    const contract = await lockContract(tx, contractId, userId);
    if (!contract.providerSubscriptionId) throw new ConflictError('A renovação automática já está desligada.', 'AUTO_RENEW_OFF');
    await dropAutoRenew(tx, contractId);
    await logEvent(tx, contractId, userId, 'auto-renew-off');
  });
  await flushProviderCancels();
}

/** Cancela no provedor o que já foi desligado aqui. O que falhar fica na fila. */
export async function flushProviderCancels(): Promise<void> {
  const rows = await paymentsSql`SELECT id, unnest(provider_cancel_ids) AS provider_id FROM bot_contracts WHERE cardinality(provider_cancel_ids) > 0`;
  for (const row of rows) {
    const id = str(row.provider_id);
    try {
      const provider = getPaymentProvider();
      if ((await provider.getSubscription(id)).status !== 'CANCELLED') await provider.cancelSubscription(id);
      await paymentsSql`UPDATE bot_contracts SET provider_cancel_ids = array_remove(provider_cancel_ids, ${id}) WHERE id = ${str(row.id)}`;
    } catch (error) {
      console.error(`[bot-billing] recorrência do contrato ${str(row.id)} ainda não cancelada no provedor:`, (error as Error).message);
    }
  }
}

/** Módulo adicionado, removido ou desconto encerrado: a próxima cobrança precisa do valor novo. */
export async function syncProviderAmounts(): Promise<void> {
  const contracts = await withModules(await paymentsSql`SELECT * FROM bot_contracts WHERE provider_subscription_id IS NOT NULL`);
  for (const contract of contracts) {
    try {
      const { totalCents } = await periodQuote(contract);
      if (totalCents === contract.providerAmountCents) continue;
      await getPaymentProvider().updateSubscriptionAmount(str(contract.providerSubscriptionId), totalCents, 'BRL');
      await paymentsSql`UPDATE bot_contracts SET provider_amount_cents = ${totalCents}
                         WHERE id = ${contract.id} AND provider_subscription_id = ${contract.providerSubscriptionId}`;
    } catch (error) {
      console.error(`[bot-billing] valor da recorrência do contrato ${contract.id} não atualizado:`, (error as Error).message);
    }
  }
}

async function contractOfProvider(id: string): Promise<Contract | undefined> {
  const rows = id ? await paymentsSql`SELECT * FROM bot_contracts WHERE ${id} = ANY(provider_history)` : [];
  return (await withModules(rows))[0];
}

/** `false` = a recorrência não é de um contrato de bot. O estado já veio consultado no provedor. */
export async function handleSubscriptionStatus(providerSubscriptionId: string, status: SubscriptionStatus): Promise<boolean> {
  const contract = await contractOfProvider(providerSubscriptionId);
  if (!contract) return false;
  if (contract.providerSubscriptionId !== providerSubscriptionId || status === 'ACTIVE' || status === 'PENDING') return true;
  // Cancelada fora do site (no aplicativo do provedor, por exemplo).
  await paymentsSql`UPDATE bot_contracts SET provider_subscription_id = NULL, provider_amount_cents = NULL, updated_at = now()
                     WHERE id = ${contract.id} AND provider_subscription_id = ${providerSubscriptionId}`;
  await logEvent(paymentsSql, contract.id, 'system', 'auto-renew-off', { provider: status });
  await notifyContract('auto-renew-off', contract, providerSubscriptionId, (await periodQuote(contract)).totalCents);
  return true;
}

/** Cobrança consultada no provedor. `false` = não é de um contrato de bot. Idempotente. */
export async function handleSubscriptionCharge(
  charge: ProviderSubscriptionCharge, payments: Pick<PaymentService, 'recordPaidCharge'>,
): Promise<boolean> {
  const contract = await contractOfProvider(charge.providerSubscriptionId);
  if (!contract) return false;
  const key = `auto:${charge.id}`;

  if (charge.status === 'DECLINED') {
    await logEvent(paymentsSql, contract.id, 'system', 'auto-charge-declined', { chargeId: charge.id });
    await notifyContract('charge-failed', contract, charge.id, charge.amountCents);
    return true;
  }
  if (charge.status !== 'PAID' || !charge.providerPaymentId) return true;

  const known = await paymentsSql`SELECT 1 FROM payments WHERE idempotency_key = ${`bot-${key}`} AND status <> 'PENDING'`;
  if (known[0]) return true;

  const quote = await periodQuote(contract);
  // O valor pode ter mudado entre a cobrança e esta confirmação: o que foi autorizado na recorrência também vale.
  if (charge.amountCents < Math.min(quote.totalCents, contract.providerAmountCents ?? quote.totalCents)) {
    const logged = await paymentsSql`SELECT 1 FROM bot_contract_events WHERE contract_id = ${contract.id}
                                        AND kind = 'auto-charge-mismatch' AND data->>'chargeId' = ${charge.id}`;
    if (!logged[0]) {
      console.error(`[bot-billing] cobrança ${charge.id} do contrato ${contract.id} com valor menor que o esperado`);
      await logEvent(paymentsSql, contract.id, 'system', 'auto-charge-mismatch',
        { chargeId: charge.id, amountCents: charge.amountCents, expectedCents: quote.totalCents });
    }
    return true;
  }
  const order = await createCharge(contract, { ...quote, totalCents: charge.amountCents }, { kind: 'period', key, auto: true });
  await payments.recordPaidCharge(order, charge.providerPaymentId, `bot-${key}`);
  return true;
}

/** Conciliação: o aviso de uma cobrança pode ter se perdido. */
export async function reconcileAutoRenew(payments: Pick<PaymentService, 'recordPaidCharge'>): Promise<void> {
  const rows = await paymentsSql`
    SELECT id, provider_subscription_id FROM bot_contracts
     WHERE provider_subscription_id IS NOT NULL AND period_end < now() + interval '1 hour'`;
  for (const row of rows) {
    try {
      const charges = await getPaymentProvider().listSubscriptionCharges(str(row.provider_subscription_id));
      for (const charge of charges) if (charge.status === 'PAID') await handleSubscriptionCharge(charge, payments);
    } catch (error) {
      console.error(`[bot-billing] renovação do contrato ${str(row.id)} não conciliada:`, (error as Error).message);
    }
  }
}
