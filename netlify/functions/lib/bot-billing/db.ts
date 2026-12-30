import { botSql } from '../botDb';
import { AUTH_DB_ENV, transactionFor, type SqlClient, type SqlTransaction } from '../db';

/** Contratos ficam no banco do site, junto de orders/payments; `bot` é o banco do bot. Leituras simples usam `paymentsSql`. */
type BillingDb = { tx: SqlTransaction; bot: SqlClient };

const real: BillingDb = { tx: transactionFor(AUTH_DB_ENV), bot: botSql };
let current = real;

export const billingTx: SqlTransaction = (fn) => current.tx(fn);
export const billingBotSql: SqlClient = (strings, ...values) => current.bot(strings, ...values);

export function setBillingDbForTesting(db: BillingDb | null): void {
  current = db ?? real;
}
