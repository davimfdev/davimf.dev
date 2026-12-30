/**
 * Contrato de provedor de pagamento.
 *
 * Orders, Products, licenças e e-mails falam SÓ com esta interface. Nenhum
 * detalhe de Mercado Pago (ou de qualquer outro) vaza para fora de
 * providers/<nome>/. Para adicionar Pagar.me/Stripe basta implementar isto e
 * registrar em providers/registry.ts.
 */

import type { Cents } from '../domain/money';
import type { PaymentMethodKind, PaymentStatus, SubscriptionStatus } from '../domain/types';

/** Identificação fiscal do pagador (CPF/CNPJ). Nunca dado de cartão. */
export type PayerIdentification = {
  type: string;
  number: string;
};

export type PayerAddress = {
  zipCode: string;
  streetName: string;
  streetNumber: string;
  neighborhood?: string;
  city?: string;
  state?: string;
  complement?: string;
};

export type Payer = {
  email: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  identification?: PayerIdentification;
  address?: PayerAddress;
};

/**
 * Metadados REAIS do pagador para análise de risco do provider.
 *
 * Cada campo é opcional porque só pode ser enviado quando a fonte
 * autenticada realmente o expõe. Nada aqui é inventado para pontuar melhor:
 * ausência de dado significa ausência do campo no payload.
 */
export type PayerMetadata = {
  /** Data ISO de criação da conta, quando o provedor de identidade a expõe. */
  registrationDate?: string;
  /** Data ISO da compra anterior confirmada, quando existir. */
  lastPurchase?: string;
  /** Tipo de autenticação da sessão, quando conhecido ('discord', ...). */
  authenticationType?: string;
};

export type BaseChargeInput = {
  /** Referência do PEDIDO no nosso banco. O provider só espelha. */
  reference: string;
  amountCents: Cents;
  currency: string;
  description: string;
  payer: Payer;
  /** Repassada ao provider quando ele suporta idempotência nativa. */
  idempotencyKey: string;
  /** Quantidade do PEDIDO (banco). Nunca vem do corpo HTTP. */
  quantity: number;
  /** Código externo do item = `code` do Product (banco). */
  itemCode: string;
  /** Categoria do catálogo do provider. Constante de backend documentada. */
  itemCategoryId: string;
  /**
   * Device ID gerado pelo SDK do provider no navegador. É request-scoped:
   * o provider só o traduz em header. Nunca é persistido nem registrado em log.
   */
  deviceId?: string;
  /** Só metadados verdadeiros; ausente quando não há fonte real. */
  payerMetadata?: PayerMetadata;
  metadata?: Record<string, unknown>;
};

export type CreatePixInput = BaseChargeInput & {
  /** Minutos até o QR expirar. */
  expiresInMinutes?: number;
};

export type CreateCardInput = BaseChargeInput & {
  /**
   * Token gerado NO FRONTEND pelo mecanismo seguro do provider.
   * O backend nunca vê PAN nem CVV.
   */
  cardToken: string;
  /** ID da bandeira/meio conforme o provider ('master', 'visa', ...). */
  paymentMethodId: string;
  installments: number;
};

export type CreateBoletoInput = BaseChargeInput & {
  expiresInDays?: number;
};

export type SavePaymentMethodInput = {
  /** Token de uso único do frontend. */
  cardToken: string;
  payer: Payer;
  /** Referência de cliente já existente no provider, quando houver. */
  providerCustomerId?: string;
};

export type ChargeSavedMethodInput = BaseChargeInput & {
  providerCustomerId: string;
  providerMethodId: string;
  /** Alguns providers exigem um CVV token novo; nunca o CVV em si. */
  cardToken?: string;
  installments?: number;
};

export type CreateSubscriptionInput = {
  reference: string;
  amountCents: Cents;
  currency: string;
  reason: string;
  payer: Payer;
  cardToken: string;
  intervalUnit: 'days' | 'months';
  intervalCount: number;
  /** ISO date; o provider cobra a primeira parcela aqui. */
  startDate?: string;
  endDate?: string;
  backUrl: string;
  idempotencyKey: string;
};

/** Dados de exibição de um meio de pagamento assíncrono (Pix/boleto). */
export type PaymentDisplay = {
  pixQrCode?: string;
  pixQrCodeBase64?: string;
  boletoDigitableLine?: string;
  boletoBarcode?: string;
  ticketUrl?: string;
  /** Só metadados não sensíveis do cartão. */
  cardBrand?: string;
  cardLastFour?: string;
  /** Redirecionamento imposto pelo banco (3DS). Exceção permitida. */
  threeDsUrl?: string;
};

export type ProviderPaymentResult = {
  /** ID do agregador (Order/preapproval). */
  providerPaymentId: string;
  /** ID da transação dentro do agregador, quando existir. */
  providerTxnId: string | null;
  status: PaymentStatus;
  statusDetail: string | null;
  method: PaymentMethodKind;
  amountCents: Cents;
  currency: string;
  installments: number;
  refundedCents: Cents;
  expiresAt: string | null;
  display: PaymentDisplay;
  /** Payload cru para auditoria. NUNCA contém PAN/CVV. */
  raw: Record<string, unknown>;
};

export type ProviderSubscriptionResult = {
  providerSubscriptionId: string;
  status: SubscriptionStatus;
  nextBillingDate: string | null;
  raw: Record<string, unknown>;
};

/** Uma cobrança já feita (ou tentada) por uma recorrência. */
export type ProviderSubscriptionCharge = {
  id: string;
  providerSubscriptionId: string;
  /** Pagamento gerado; ausente enquanto o provider não cobrou. */
  providerPaymentId: string | null;
  status: PaymentStatus;
  amountCents: Cents;
};

export type ProviderSavedMethod = {
  providerCustomerId: string | null;
  providerMethodId: string | null;
  brand: string | null;
  lastFour: string | null;
  expMonth: number | null;
  expYear: number | null;
  holderName: string | null;
};

export type RefundInput = {
  providerPaymentId: string;
  /** Ausente = reembolso integral. */
  amountCents?: Cents;
  providerTxnId?: string | null;
  idempotencyKey: string;
};

export type RefundResult = {
  status: PaymentStatus;
  refundedCents: Cents;
  raw: Record<string, unknown>;
};

/** O que o provider extrai de uma notificação, já normalizado. */
export type NormalizedWebhook = {
  /** Chave estável do evento - base da deduplicação. */
  eventKey: string;
  eventType: string;
  resource: 'payment' | 'subscription' | 'subscription_charge' | 'chargeback' | 'fraud' | 'claim' | 'unknown';
  resourceId: string | null;
  /** Preenchido quando o provider foi consultado para confirmar o estado real. */
  payment?: ProviderPaymentResult;
  subscription?: ProviderSubscriptionResult;
  subscriptionCharge?: ProviderSubscriptionCharge;
  raw: Record<string, unknown>;
};

export type WebhookRequest = {
  /** Corpo CRU, byte a byte - assinaturas são calculadas sobre ele ou sobre headers. */
  rawBody: string;
  headers: Record<string, string | undefined>;
  url: string;
};

export interface PaymentProvider {
  readonly name: string;

  createPixPayment(input: CreatePixInput): Promise<ProviderPaymentResult>;
  createCardPayment(input: CreateCardInput): Promise<ProviderPaymentResult>;
  createBoletoPayment(input: CreateBoletoInput): Promise<ProviderPaymentResult>;
  getPayment(providerPaymentId: string): Promise<ProviderPaymentResult>;
  refundPayment(input: RefundInput): Promise<RefundResult>;
  savePaymentMethod(input: SavePaymentMethodInput): Promise<ProviderSavedMethod>;
  chargeSavedPaymentMethod(input: ChargeSavedMethodInput): Promise<ProviderPaymentResult>;
  createSubscription(input: CreateSubscriptionInput): Promise<ProviderSubscriptionResult>;
  cancelSubscription(providerSubscriptionId: string): Promise<ProviderSubscriptionResult>;
  getSubscription(providerSubscriptionId: string): Promise<ProviderSubscriptionResult>;
  /** Vale a partir da próxima cobrança. */
  updateSubscriptionAmount(providerSubscriptionId: string, amountCents: Cents, currency: string): Promise<void>;
  listSubscriptionCharges(providerSubscriptionId: string): Promise<ProviderSubscriptionCharge[]>;
  /**
   * Valida a assinatura da notificação e devolve o evento normalizado.
   * Retorna `null` quando a assinatura é inválida - o caller responde 401.
   */
  processWebhook(request: WebhookRequest): Promise<NormalizedWebhook | null>;
}
