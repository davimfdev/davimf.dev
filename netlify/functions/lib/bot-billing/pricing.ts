/** Contas da assinatura, sem banco: dependências, preço por período, desconto e valor proporcional. */

import { MODULE_REQUIRES } from '../dashboard/modules';
import type { Cents } from '../payments/domain/money';

export type Interval = 'month' | 'year';

export type PlanModule = {
  code: string;
  label: string;
  description: string;
  monthlyPriceCents: Cents;
  requires: string[];
  required: boolean;
  active: boolean;
  sort: number;
};

/** `priceCents` é por período do contrato (mês ou ano). */
export type Item = { module: string; priceCents: Cents };

export type Quote = { items: Item[]; subtotalCents: Cents; discountCents: Cents; totalCents: Cents };

/** Menor cobrança que o provedor aceita. Abaixo disso, um módulo no meio do período entra sem cobrança. */
export const MIN_CHARGE_CENTS = 100;

/** O catálogo pode acrescentar dependências, mas nunca tirar as que o bot exige (MODULE_REQUIRES). */
function requirements(code: string, catalog: PlanModule[]): string[] {
  return [...(MODULE_REQUIRES[code] ?? []), ...(catalog.find((module) => module.code === code)?.requires ?? [])];
}

/** Os módulos pedidos, mais os obrigatórios e tudo de que eles dependem, na ordem do catálogo. */
export function withRequirements(codes: string[], catalog: PlanModule[]): string[] {
  const all = new Set<string>();
  const queue = [...catalog.filter((module) => module.required).map((module) => module.code), ...codes];
  for (const code of queue) {
    if (all.has(code)) continue;
    all.add(code);
    queue.push(...requirements(code, catalog));
  }
  return catalog.map((module) => module.code).filter((code) => all.has(code));
}

/** `code` e tudo dentro de `codes` que não funciona sem ele. */
export function withDependents(code: string, codes: string[], catalog: PlanModule[]): string[] {
  const out = [code];
  for (const lost of out) {
    out.push(...codes.filter((other) => !out.includes(other) && requirements(other, catalog).includes(lost)));
  }
  return out;
}

export function periodPrice(module: PlanModule, interval: Interval, annualMonthsCharged: number): Cents {
  return interval === 'year' ? module.monthlyPriceCents * annualMonthsCharged : module.monthlyPriceCents;
}

export function quoteOf(items: Item[], promoPercent: number | null): Quote {
  const subtotalCents = items.reduce((sum, item) => sum + item.priceCents, 0);
  const discountCents = Math.floor((subtotalCents * (promoPercent ?? 0)) / 100);
  return { items, subtotalCents, discountCents, totalCents: subtotalCents - discountCents };
}

/** Parte do preço que cobre de agora até o fim do que já está pago (pode passar de um período se renovou antes). */
export function prorated(priceCents: Cents, remainingMs: number, periodMs: number): Cents {
  return Math.max(0, Math.floor((priceCents * remainingMs) / periodMs));
}
