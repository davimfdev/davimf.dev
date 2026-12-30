// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, cleanup, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { RolesSection } from '../sections/RolesSection';
import { SecuritySection } from '../sections/SecuritySection';
import { ModulesSection } from '../sections/ModulesSection';
import { OverviewSection } from '../sections/OverviewSection';
import { TicketsSection } from '../sections/ServiceSections';
import { VerificationSection } from '../sections/VerificationSection';
import { dashboardSections, SectionPage } from '../sections';
import { fakeContext, renderSection as renderWith } from './context';
import type { GuildConfigResponse } from '../api';

afterEach(cleanup);

const data = {
  guild: { id: 'g1', name: 'Aurora', accessLevel: 'owner', canManageAccess: true },
  config: { toggles: { 'sec:automod': true } },
  channels: [], roles: [],
  info: {
    icon: null, online: true, lastSeenAt: null, ownerId: '1', ownerName: 'dono', ownerAvatar: null, members: 10, joinedAt: null, admin: true,
    botName: 'Principal', botUserId: '2', startedAt: null,
  },
  health: { channelCount: 3, roleCount: 2 },
  collections: {},
} as unknown as GuildConfigResponse;

const ctx = fakeContext({ toggles: { 'sec:automod': true } }, { data });
const renderSection = (ui: ReactNode, context = ctx) => renderWith(ui, context);

describe('dashboard sections', () => {
  it('RolesSection renders the role editor and the access editor', () => {
    renderSection(<RolesSection />);
    expect(screen.getByText('Cargos operacionais')).toBeTruthy();
    expect(screen.getByText('Quem pode configurar')).toBeTruthy();
  });
  it('SecuritySection saves the AutoMod and asks the bot to apply it', async () => {
    const context = fakeContext({ settings: { 'eco:daily': 5, 'sec:automod-content': 'sexual' } });
    renderSection(<SecuritySection />, context);
    const save = (title: string) => fireEvent.click(within(screen.getByRole('region', { name: title })).getByRole('button', { name: 'Salvar alterações' }));

    expect((screen.getByLabelText(/^Bloquear convites/) as HTMLInputElement).checked).toBe(true); // padrão do bot
    fireEvent.change(screen.getByLabelText(/^Palavras bloqueadas/), { target: { value: 'foo\n bar \n' } });
    expect((screen.getByLabelText(/^Palavras bloqueadas/) as HTMLTextAreaElement).value).toContain('\n');
    save('AutoMod');
    expect(await screen.findByText('Alterações salvas. Feito pelo bot.')).toBeTruthy();
    expect(context.saveMap).toHaveBeenLastCalledWith('settings', { 'sec:automod-keywords': 'foo,bar' });
    expect(context.runAction).toHaveBeenCalledWith('automod-sync');

    // 'sexual' sozinho é o formato antigo: vale para texto e imagem.
    fireEvent.click(screen.getByLabelText('Conteúdo sexual: texto'));
    save('Verificação de conteúdo (IA)');
    await waitFor(() => expect(context.saveMap).toHaveBeenLastCalledWith('settings', { 'sec:automod-content': 'sexual:image' }));
  });
  it('TicketsSection saves the panel message and sends the images one link per line', async () => {
    const context = fakeContext();
    renderSection(<TicketsSection />, context);
    const card = within(screen.getByRole('region', { name: 'Mensagem do painel' }));
    fireEvent.change(card.getByLabelText(/^Mensagem/), { target: { value: '# Loja\n---\nOi' } });
    fireEvent.click(card.getByRole('button', { name: 'Salvar alterações' }));
    await waitFor(() => expect(context.saveMap).toHaveBeenCalledWith('settings', { 'ticket:panel-message': '# Loja\n---\nOi' }));

    const send = card.getByRole('button', { name: 'Enviar' }) as HTMLButtonElement;
    const links = (value: string) => fireEvent.change(card.getByLabelText('Links das imagens'), { target: { value } });
    links('https://a/1.png\nhttp://a/2.png');
    expect(send.disabled).toBe(true);
    links('https://a/1.png\n\nhttps://a/2.png\n');
    fireEvent.click(send);
    await waitFor(() => expect(context.runAction).toHaveBeenCalledWith('ticket-images', { urls: 'https://a/1.png\nhttps://a/2.png' }));
  });
  it('VerificationSection hides the channels when turned on, like the /setup', async () => {
    const context = fakeContext();
    renderSection(<VerificationSection />, context);
    fireEvent.click(screen.getByLabelText(/^Verificação/));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));
    await waitFor(() => expect(context.runAction).toHaveBeenCalledWith('verify-hide'));
    expect(context.saveMap).toHaveBeenCalledWith('toggles', { 'sec:verify': true });
  });
  it.each(dashboardSections.map((section) => [section.id, section] as const))('%s renders with an empty configuration', (_id, section) => {
    renderSection(<SectionPage section={section} />, { ...ctx, data: { ...data, guild: { ...data.guild, accessLevel: 'support' }, config: {} } });
    expect(screen.getByRole('heading', { level: 1, name: section.label })).toBeTruthy();
  });
  it('explains why a page is not available instead of showing it', () => {
    const page = (id: string) => <SectionPage section={dashboardSections.find((section) => section.id === id)!} />;
    renderSection(page('modules'));
    expect(screen.getByText('Só o suporte global liga e desliga módulos.')).toBeTruthy();
    cleanup();
    renderSection(page('tickets'), { ...ctx, moduleOn: (name) => name !== 'Tickets' });
    expect(screen.getByText(/O módulo Tickets está desligado/)).toBeTruthy();
    expect(screen.queryByText('Categorias de tickets')).toBeNull();
  });
  it('ModulesSection turns a module off, keeping the ones already off', async () => {
    renderSection(<ModulesSection />, { ...ctx, moduleOn: (name) => name !== 'Facs' });
    expect((screen.getByLabelText(/^Facs/) as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByLabelText(/^Tickets/));
    expect(ctx.saveModules).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/^Motivo/), { target: { value: 'pedido do cliente' } });
    fireEvent.click(screen.getByLabelText(/^Tickets/));
    expect(await screen.findByText('Alterações salvas.')).toBeTruthy();
    expect(ctx.saveModules).toHaveBeenCalledWith(['Tickets', 'Facs'], 'pedido do cliente');
  });
  it('ModulesSection leaves the modules of a subscribed guild to the subscription', () => {
    renderSection(<ModulesSection />, { ...ctx, data: { ...data, config: { subscription_status: 'active' } } });
    expect((screen.getByLabelText(/^Tickets/) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByRole('link', { name: 'Assinaturas' })).toBeTruthy();
  });
  it('OverviewSection offers the support access only to the global support', () => {
    renderSection(<OverviewSection />);
    expect(screen.queryByText('Liberar meu acesso')).toBeNull();
    cleanup();
    renderSection(<OverviewSection />, { ...ctx, data: { ...data, guild: { ...data.guild, accessLevel: 'support' } } });
    expect(screen.getByText('Liberar meu acesso')).toBeTruthy();
  });
  it('OverviewSection renders the overview heading', () => {
    renderSection(<OverviewSection />);
    expect(screen.getByRole('heading', { name: 'Visão geral' })).toBeTruthy();
  });
});
