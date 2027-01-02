// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dashboardApi } from '../../bot-dashboard/api';
import { ApiError } from '../../checkout/api';
import BotBilling from '../../../pages/BotBilling';
import BotPlans from '../../../pages/BotPlans';
import MyBots from '../../../pages/MyBots';
import { plansAdminApi, plansApi, toCents, toggleModule, type Contract, type Overview, type PlanCatalog } from '../api';

const module = (code: string, monthlyPriceCents: number, requires: string[] = [], required = false) =>
  ({ code, label: code, description: `sobre ${code}`, monthlyPriceCents, required, requires });
const catalog: PlanCatalog = {
  // "Backup" não existe no código do site: vem só do catálogo.
  modules: [module('Base', 3990, [], true), module('Tickets', 1500, ['Base']), module('Vendas', 2000, ['Base', 'Tickets']), module('Backup', 900, ['Base'])],
  intervals: ['month', 'year'], annualMonthsCharged: 10, trialDays: 7, graceDays: 5,
};
const contract = (over: Partial<Contract> = {}): Contract => ({
  id: 'c1', status: 'ACTIVE', interval: 'month', periodEnd: '2027-01-20T12:00:00Z', cancelAtPeriodEnd: false, promoCode: null, promoPercent: null, promoCyclesLeft: null,
  modules: [{ code: 'Base', label: 'Base', priceCents: 3990, removeAt: null, required: true, keepable: false }, { code: 'Tickets', label: 'Tickets', priceCents: 1500, removeAt: null, required: false, keepable: false }],
  granted: [], nextAmountCents: 5490, graceEndsAt: null, canPay: false, autoRenew: false, guild: { id: 'g', name: 'Cidade' }, bot: { id: 'b', name: 'LojaBot', status: 'online' }, charges: [], createdAt: '', ...over,
});
const open = (ui: React.ReactNode, path = '/') => render(<MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>);

beforeEach(() => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  vi.spyOn(plansApi, 'catalog').mockResolvedValue(catalog);
  vi.spyOn(dashboardApi, 'session').mockResolvedValue({ userId: '1', scopes: [] });
  vi.spyOn(plansApi, 'quote').mockImplementation(async (modules, interval) => ({
    items: modules.map((code) => ({ module: code, priceCents: 1 })), subtotalCents: modules.length * 100, discountCents: 0, totalCents: modules.length * 100, interval, promo: null,
  }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('configurador', () => {
  it('marcar Vendas marca Tickets, desmarcar Tickets tira Vendas, e o total vem do servidor', async () => {
    open(<BotPlans />);
    fireEvent.click(await screen.findByRole('checkbox', { name: /^Vendas/ }));
    expect((screen.getByRole('checkbox', { name: /^Tickets/ }) as HTMLInputElement).checked).toBe(true);
    expect(await screen.findByText(/R\$\s3,00/)).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: /^Tickets/ }));
    expect((screen.getByRole('checkbox', { name: /^Vendas/ }) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByRole('checkbox', { name: /^Base/ }) as HTMLInputElement).disabled).toBe(true);
  });

  it('mostra um módulo futuro sem mudar a tela, e o teste manda só a escolha', async () => {
    const create = vi.spyOn(plansApi, 'create').mockResolvedValue({ contractId: 'c1', order: null });
    open(<BotPlans />, '/bots?modules=Backup&plan=year');
    expect((await screen.findByRole('checkbox', { name: /^Backup/ }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(await screen.findByRole('button', { name: 'Testar 7 dias grátis' }));
    fireEvent.change(screen.getByLabelText(/E-mail/), { target: { value: 'a@b.co' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /Li e concordo/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Começar teste' }));
    await waitFor(() => expect(create).toHaveBeenCalledWith({ email: 'a@b.co', modules: ['Base', 'Backup'], interval: 'year', promo: '', trial: true }));
  });

  it('desmarcar em cadeia', () => {
    expect(toggleModule(['Tickets', 'Vendas'], 'Tickets', catalog.modules)).toEqual([]);
  });
});

describe('página do cliente', () => {
  it('mostra o valor de agora e o mensal antes de cobrar um módulo', async () => {
    vi.spyOn(plansApi, 'contracts').mockResolvedValue([contract()]);
    const upgrade = vi.spyOn(plansApi, 'upgradeQuote').mockResolvedValue({ items: [{ module: 'Vendas', priceCents: 2000 }], subtotalCents: 700, discountCents: 0, totalCents: 700 });
    open(<MyBots />);
    expect(await screen.findByText('Vence em 20/01/2027.')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Adicionar Vendas' }));
    expect(await screen.findByText(/R\$\s7,00 agora.*mais R\$\s20,00 por mês/)).toBeTruthy();
    expect(upgrade).toHaveBeenCalledWith('c1', ['Vendas']);
  });

  it('explica o atraso, oferece pagar e não mostra o token depois de salvo', async () => {
    vi.spyOn(plansApi, 'contracts').mockResolvedValue([contract({ status: 'PAST_DUE', canPay: true, graceEndsAt: '2027-01-25T12:00:00Z', guild: null, bot: null })]);
    const register = vi.spyOn(plansApi, 'registerBot').mockResolvedValue({ botName: 'LojaBot', enabled: true });
    open(<MyBots />);
    expect(await screen.findByText(/O bot continua até 25\/01\/2027/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Renovar' })).toBeTruthy();
    const input = screen.getByLabelText('Token do bot') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'a.b.c' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar bot' }));
    await waitFor(() => expect(register).toHaveBeenCalledWith('c1', 'a.b.c'));
    await waitFor(() => expect(input.value).toBe(''));
  });

  it('assinatura de R$ 0 renova sozinha e não oferece pagamento', async () => {
    vi.spyOn(plansApi, 'contracts').mockResolvedValue([contract({ nextAmountCents: 0 })]);
    open(<MyBots />);
    expect(await screen.findByText('Renova sozinha em 20/01/2027.')).toBeTruthy();
    expect(screen.queryByText(/Próxima cobrança/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Renovar/ })).toBeNull();
  });

  it('pede login', async () => {
    vi.spyOn(plansApi, 'contracts').mockRejectedValue(new ApiError('UNAUTHORIZED', 'x', 401));
    open(<MyBots />);
    expect(await screen.findByRole('link', { name: 'Entrar' })).toBeTruthy();
  });
});

describe('página do suporte', () => {
  const overview: Overview = {
    totals: { clients: 1, mrrCents: 5490, overdueCents: 0, receivedCents: 5490, byStatus: { PENDING: 0, TRIAL: 0, ACTIVE: 1, PAST_DUE: 0, SUSPENDED: 0, CANCELLED: 0 } },
    contracts: [{ id: 'c1', userId: 'u1', userEmail: 'a@b.co', status: 'ACTIVE', interval: 'month', periodEnd: '2027-01-20T12:00:00Z', cancelAtPeriodEnd: false, botUserId: 'b', guildId: 'g', guildName: 'Cidade', promoCode: null, modules: [{ module: 'Base', priceCents: 3990, removeAt: null }], granted: [], mrrCents: 3990, attention: false }],
    catalog: catalog.modules.map((item, sort) => ({ ...item, active: true, sort })),
    settings: { monthlyEnabled: true, annualEnabled: true, annualMonthsCharged: 10, trialDays: 0, graceDays: 5, reminderDays: 3 }, promotions: [],
    legacy: [{ guildId: 'g2', guildName: 'Antigo', ownerId: '100000000000000001', clientName: 'Alfa', hosted: true, disabledModules: ['Vendas', 'Backup'] }],
  };

  it('só libera módulo com motivo', async () => {
    vi.spyOn(plansAdminApi, 'overview').mockResolvedValue(overview);
    vi.spyOn(plansAdminApi, 'history').mockResolvedValue({ events: [], charges: [] });
    const grant = vi.spyOn(plansAdminApi, 'grant').mockResolvedValue({});
    open(<BotBilling />);
    fireEvent.click(await screen.findByRole('button', { name: 'Detalhes' }));
    const button = await screen.findByRole('button', { name: 'Liberar Tickets' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/^Motivo/), { target: { value: 'cortesia' } });
    fireEvent.click(button);
    await waitFor(() => expect(grant).toHaveBeenCalledWith('c1', 'Tickets', 'cortesia'));
  });

  it('vincula um cliente antigo com o preço combinado, só dos módulos ligados', async () => {
    vi.spyOn(plansAdminApi, 'overview').mockResolvedValue(overview);
    const adopt = vi.spyOn(plansAdminApi, 'adopt').mockResolvedValue({});
    open(<BotBilling />);
    fireEvent.click(await screen.findByRole('button', { name: 'Vincular Antigo' }));
    const form = within(screen.getByRole('button', { name: 'Vincular sem cobrar' }).closest('form')!);
    fireEvent.change(form.getByLabelText('E-mail do cliente'), { target: { value: 'c@d.co' } });
    fireEvent.change(form.getByLabelText('Próximo vencimento'), { target: { value: '2027-02-10' } });
    fireEvent.change(form.getByLabelText('Período'), { target: { value: 'year' } });
    expect((form.getByLabelText(/^Base por ano/) as HTMLInputElement).value).toBe('399,00');
    fireEvent.change(form.getByLabelText('Período'), { target: { value: 'month' } });
    fireEvent.change(form.getByLabelText(/^Base por mês/), { target: { value: '25,5' } });
    fireEvent.change(form.getByLabelText('Motivo'), { target: { value: 'cliente antigo' } });
    fireEvent.click(form.getByRole('button', { name: 'Vincular sem cobrar' }));
    await waitFor(() => expect(adopt).toHaveBeenCalledWith(expect.objectContaining({ guildId: 'g2', userId: '100000000000000001', dueAt: '2027-02-10T23:59:59-03:00', prices: { Base: 2550, Tickets: 1500 } })));
  });

  it('repete o cliente em outro servidor e põe servidor na assinatura que ficou sem', async () => {
    vi.spyOn(plansAdminApi, 'overview').mockResolvedValue({ ...overview, contracts: [{ ...overview.contracts[0], guildId: null, guildName: null, mrrCents: 0 }] });
    vi.spyOn(plansAdminApi, 'history').mockResolvedValue({ events: [], charges: [] });
    const link = vi.spyOn(plansAdminApi, 'link').mockResolvedValue({});
    open(<BotBilling />);
    expect(await screen.findByText(/renova sozinha em 20\/01\/2027/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Vincular Antigo' }));
    fireEvent.change(screen.getByLabelText('Cliente já cadastrado'), { target: { value: 'u1 a@b.co' } });
    expect([(screen.getByLabelText('Discord do cliente (id)') as HTMLInputElement).value, (screen.getByLabelText('E-mail do cliente') as HTMLInputElement).value]).toEqual(['u1', 'a@b.co']);
    fireEvent.click(screen.getByRole('button', { name: 'Detalhes' }));
    fireEvent.change(screen.getByLabelText(/^Servidor desta assinatura/), { target: { value: 'g2' } });
    fireEvent.change(screen.getByLabelText(/^MotivoObrigatório/), { target: { value: 'meu servidor' } });
    fireEvent.click(screen.getByRole('button', { name: 'Usar neste servidor' }));
    await waitFor(() => expect(link).toHaveBeenCalledWith('c1', 'g2', 'meu servidor'));
  });

  it('converte valores em reais sem perder centavos', () => {
    expect([toCents('39,90'), toCents('19.99'), toCents('0'), toCents('abc'), toCents('-1')]).toEqual([3990, 1999, 0, null, null]);
  });
});
