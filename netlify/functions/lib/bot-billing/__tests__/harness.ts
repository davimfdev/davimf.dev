/**
 * Postgres de verdade, dentro do processo: roda as migrações do site e as consultas reais dos contratos.
 * O provedor de pagamento, o e-mail e o Discord são falsos; nenhum teste sai da máquina.
 */

import { readFileSync } from 'node:fs';
import { PGlite, type Transaction } from '@electric-sql/pglite';
import { NotificationService, setNotificationServiceForTesting } from '../../payments/application/NotificationService';
import { PaymentService, setPaymentServiceForTesting } from '../../payments/application/PaymentService';
import { setPaymentsSqlForTesting } from '../../payments/infrastructure/db';
import type {
  PaymentProvider, ProviderPaymentResult, ProviderSubscriptionCharge, ProviderSubscriptionResult,
} from '../../payments/providers/PaymentProvider';
import { setPaymentProviderForTesting } from '../../payments/providers/registry';
import type { SqlClient } from '../../db';
import { setBillingDbForTesting } from '../db';

const tag = (db: PGlite | Transaction): SqlClient => async (strings, ...values) =>
  (await db.query<Record<string, unknown>>(strings.reduce((text, part, i) => `${text}$${i}${part}`), values)).rows;

const migration = (name: string) => readFileSync(new URL(`../../../../../db/${name}`, import.meta.url), 'utf8');

// Só as colunas do banco do bot que a cobrança usa (migrações do BaseBot até a 110).
const BOT_SCHEMA = `
  CREATE TABLE bot_instances (id uuid PRIMARY KEY, client_name text, bot_user_id text NOT NULL, bot_name text, version text, started_at timestamptz);
  CREATE TABLE bot_guilds (guild_id text PRIMARY KEY, bot_instance_id uuid NOT NULL REFERENCES bot_instances(id), guild_name text, owner_id text,
    bot_present boolean NOT NULL DEFAULT true, last_seen_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE guild_config (guild_id text PRIMARY KEY, disabled_modules jsonb NOT NULL DEFAULT '["Tickets","Sales","Facs"]',
    updated_by text, updated_at timestamptz NOT NULL DEFAULT now(), subscription_status text CHECK (subscription_status IN ('active','suspended')));
  CREATE TABLE hosted_bots (id uuid PRIMARY KEY, bot_user_id text NOT NULL UNIQUE, client_name text NOT NULL, token_enc text NOT NULL,
    enabled boolean NOT NULL DEFAULT true, status text, status_detail text, status_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
    presence_status text, activities jsonb NOT NULL DEFAULT '[]',
    billing_suspended boolean NOT NULL DEFAULT false, billing_managed boolean NOT NULL DEFAULT false);
  CREATE TABLE dashboard_config_audit (actor_user_id text NOT NULL, access_level text NOT NULL CHECK (access_level IN ('support', 'owner', 'delegate')),
    target_guild_id text NOT NULL, method text NOT NULL, route text NOT NULL, operation text NOT NULL, resource_type text NOT NULL, resource_id text,
    change_summary jsonb NOT NULL, result text NOT NULL);`;

export class FakeProvider implements PaymentProvider {
  readonly name = 'mercadopago';
  /** Estado de cada cobrança "no provedor". */
  readonly payments = new Map<string, ProviderPaymentResult>();
  readonly subscriptions = new Map<string, { status: ProviderSubscriptionResult['status']; amountCents: number; startDate?: string }>();
  charges: ProviderSubscriptionCharge[] = [];
  down = false;
  private next = 0;

  private create(input: { amountCents: number }, method: 'pix' | 'card' | 'boleto', status: 'PENDING' | 'PAID'): ProviderPaymentResult {
    const payment: ProviderPaymentResult = {
      providerPaymentId: `ORD${++this.next}`, providerTxnId: null, status, statusDetail: null, method,
      amountCents: input.amountCents, currency: 'BRL', installments: 1, refundedCents: 0, expiresAt: null, display: {}, raw: {},
    };
    this.payments.set(payment.providerPaymentId, payment);
    return payment;
  }
  async createPixPayment(input: { amountCents: number }) { return this.create(input, 'pix', 'PENDING'); }
  async createBoletoPayment(input: { amountCents: number }) { return this.create(input, 'boleto', 'PENDING'); }
  async createCardPayment(input: { amountCents: number }) { return this.create(input, 'card', 'PAID'); }
  async chargeSavedPaymentMethod(input: { amountCents: number }) { return this.create(input, 'card', 'PAID'); }
  async getPayment(id: string) { return this.payments.get(id)!; }
  async refundPayment(input: { providerPaymentId: string; amountCents?: number }) {
    const amountCents = input.amountCents ?? this.payments.get(input.providerPaymentId)?.amountCents ?? 1e9;
    return { status: 'REFUNDED' as const, refundedCents: amountCents, raw: {} };
  }
  async savePaymentMethod(): Promise<never> { throw new Error('não usado'); }
  async createSubscription(input: { amountCents: number; startDate?: string }) {
    const id = `PRE${++this.next}`;
    this.subscriptions.set(id, { status: 'ACTIVE', amountCents: input.amountCents, startDate: input.startDate });
    return { providerSubscriptionId: id, status: 'ACTIVE' as const, nextBillingDate: null, raw: {} };
  }
  async getSubscription(id: string) {
    if (this.down) throw new Error('provedor fora do ar');
    return { providerSubscriptionId: id, status: this.subscriptions.get(id)!.status, nextBillingDate: null, raw: {} };
  }
  async cancelSubscription(id: string) {
    this.subscriptions.get(id)!.status = 'CANCELLED';
    return this.getSubscription(id);
  }
  async updateSubscriptionAmount(id: string, amountCents: number) { this.subscriptions.get(id)!.amountCents = amountCents; }
  async listSubscriptionCharges(id: string) { return this.charges.filter((charge) => charge.providerSubscriptionId === id); }
  async processWebhook(): Promise<null> { return null; }
}

export async function startHarness() {
  const [siteDb, botDb] = await Promise.all([PGlite.create(), PGlite.create()]);
  for (const name of ['005_payments.sql', '007_refund_requests.sql', '008_order_legal_acceptance.sql', '100_bot_subscriptions.sql']) {
    await siteDb.exec(migration(name));
  }
  await botDb.exec(BOT_SCHEMA);
  const site = tag(siteDb);
  const realBot = tag(botDb);
  const provider = new FakeProvider();
  const emails: Array<{ to: string; subject: string; text: string }> = [];
  const state = { botDown: false };
  const bot: SqlClient = async (strings, ...values) => {
    if (state.botDown) throw new Error('banco do bot fora do ar');
    return realBot(strings, ...values);
  };

  setPaymentsSqlForTesting(site);
  setBillingDbForTesting({ tx: (fn) => siteDb.transaction((tx) => fn(tag(tx))) as never, bot });
  setPaymentProviderForTesting(provider);
  const notifications = new NotificationService({ name: 'fake', send: async (message: { to: string; subject: string; text: string }) => { emails.push(message); return { id: 'e' }; } } as never);
  setNotificationServiceForTesting(notifications);
  const payments = new PaymentService(provider, undefined, undefined, notifications);
  setPaymentServiceForTesting(payments);

  return {
    site, bot: realBot, provider, payments, emails, state, migration, siteDb,
    async reset() {
      await siteDb.exec(`TRUNCATE bot_contract_events, bot_contract_charges, bot_contract_grants, bot_contract_modules, bot_contracts,
        bot_plan_promotions, payments, orders, email_dispatches CASCADE;
        DELETE FROM bot_plan_modules WHERE code NOT IN ('Base','Tickets','Sales','Facs');
        UPDATE bot_plan_modules SET active = true, monthly_price_cents = CASE code WHEN 'Base' THEN 3990 WHEN 'Tickets' THEN 1500 WHEN 'Sales' THEN 2000 ELSE 2500 END;
        UPDATE bot_plan_settings SET trial_days = 7, grace_days = 5, reminder_days = 3, annual_months_charged = 10, annual_enabled = true;`);
      await botDb.exec('TRUNCATE bot_instances, bot_guilds, guild_config, hosted_bots, dashboard_config_audit');
      emails.length = 0;
      provider.payments.clear(); provider.subscriptions.clear(); provider.charges = []; provider.down = false;
      state.botDown = false;
    },
    /** Passa o tempo para um contrato: recua as datas dele. */
    async travel(contractId: string, days: number) {
      await site`UPDATE bot_contracts SET period_start = period_start - make_interval(days => ${days}::int),
                        period_end = period_end - make_interval(days => ${days}::int) WHERE id = ${contractId}`;
      await site`UPDATE bot_contract_modules SET remove_at = remove_at - make_interval(days => ${days}::int) WHERE contract_id = ${contractId}`;
    },
    async stop() {
      setPaymentsSqlForTesting(null); setBillingDbForTesting(null); setPaymentProviderForTesting(null);
      setNotificationServiceForTesting(null); setPaymentServiceForTesting(null);
      await Promise.all([siteDb.close(), botDb.close()]);
    },
  };
}
