import { describe, expect, it } from 'vitest';
import { periodPrice, prorated, quoteOf, withDependents, withRequirements, type PlanModule } from '../pricing';

const module = (code: string, requires: string[] = [], required = false): PlanModule =>
  ({ code, label: code, description: '', monthlyPriceCents: 1000, requires, required, active: true, sort: 0 });

describe('contas da assinatura', () => {
  it('Vendas traz Tickets mesmo se o catálogo perder a dependência', () => {
    const catalog = [module('Base', [], true), module('Tickets'), module('Sales')];
    expect(withRequirements(['Sales'], catalog)).toEqual(['Base', 'Tickets', 'Sales']);
    expect(withDependents('Tickets', ['Base', 'Tickets', 'Sales'], catalog)).toEqual(['Tickets', 'Sales']);
  });

  it('um módulo futuro segue as dependências do catálogo, em cadeia', () => {
    const catalog = [module('Base', [], true), module('Tickets'), module('Sales'), module('Automation', ['Sales'])];
    expect(withRequirements(['Automation'], catalog)).toEqual(['Base', 'Tickets', 'Sales', 'Automation']);
    expect(withDependents('Tickets', ['Tickets', 'Sales', 'Automation'], catalog)).toEqual(['Tickets', 'Sales', 'Automation']);
  });

  it('preço anual, desconto e proporcional nunca arredondam contra o cliente', () => {
    expect(periodPrice(module('Base'), 'year', 10)).toBe(10_000);
    expect(quoteOf([{ module: 'Base', priceCents: 3990 }], 15)).toMatchObject({ subtotalCents: 3990, discountCents: 598, totalCents: 3392 });
    expect(prorated(1500, 10, 30)).toBe(500);
    expect(prorated(1000, 1, 3)).toBe(333);
    expect(prorated(1000, -5, 30)).toBe(0);
  });
});
