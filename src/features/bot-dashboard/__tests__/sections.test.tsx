// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, cleanup, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route, Outlet } from 'react-router-dom';
import type { ReactNode } from 'react';
import { RolesSection } from '../sections/RolesSection';
import { SecuritySection } from '../sections/SecuritySection';
import { ModulesSection } from '../sections/ModulesSection';
import { OverviewSection } from '../sections/OverviewSection';
import type { DashboardContext } from '../dashboardContext';
import type { GuildConfigResponse } from '../api';

afterEach(cleanup);

const data = {
  guild: { id: 'g1', name: 'Aurora', accessLevel: 'owner', canManageAccess: true },
  config: { toggles: { 'sec:automod': true } },
  channels: [], roles: [],
  info: {
    icon: null, online: true, lastSeenAt: null, ownerId: '1', ownerName: 'dono', members: 10, joinedAt: null, admin: true,
    botName: 'Principal', botUserId: '2', startedAt: null,
  },
  health: { channelCount: 3, roleCount: 2 },
  collections: {},
} as unknown as GuildConfigResponse;

const ctx: DashboardContext = {
  guildId: 'g1',
  data,
  configMap: (key) => (data.config[key] && typeof data.config[key] === 'object' ? data.config[key] as Record<string, unknown> : {}),
  channels: [],
  roles: [{ id: 'r1', name: 'Moderador' }],
  accessMap: { users: [], roles: [] },
  setAccessMap: vi.fn(),
  saveMap: vi.fn().mockResolvedValue(undefined),
  saveModules: vi.fn().mockResolvedValue(undefined),
  mutateCollection: vi.fn().mockResolvedValue(undefined),
};

function renderSection(ui: ReactNode, context: DashboardContext = ctx) {
  return render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={<Outlet context={context} />}>
          <Route index element={ui} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe('dashboard sections', () => {
  it('RolesSection renders the role editor and the access editor', () => {
    renderSection(<RolesSection />);
    expect(screen.getByText('Cargos operacionais')).toBeTruthy();
    expect(screen.getByText('Quem pode configurar')).toBeTruthy();
  });
  it('SecuritySection renders the toggles editor', () => {
    renderSection(<SecuritySection />);
    expect(screen.getByText('Módulos e proteções')).toBeTruthy();
  });
  it('SecuritySection saves each AutoMod block without undoing the others', async () => {
    const saveMap = vi.fn().mockResolvedValue(undefined);
    const config = { toggles: {}, settings: { 'eco:daily': 5, 'sec:automod-content': 'sexual' } } as Record<string, Record<string, unknown>>;
    renderSection(<SecuritySection />, { ...ctx, saveMap, configMap: (key) => config[key] ?? {} });
    const save = (title: string) => fireEvent.click(within(screen.getByRole('region', { name: title })).getByRole('button', { name: 'Salvar alterações' }));

    expect((screen.getByLabelText(/^Bloquear convites/) as HTMLInputElement).checked).toBe(true); // padrão do bot
    fireEvent.change(screen.getByLabelText(/^Palavras bloqueadas/), { target: { value: 'foo\n bar \n' } });
    expect((screen.getByLabelText(/^Palavras bloqueadas/) as HTMLTextAreaElement).value).toContain('\n');
    save('Limites e palavras');
    await waitFor(() => expect(saveMap).toHaveBeenLastCalledWith('settings', expect.objectContaining({ 'sec:automod-keywords': 'foo,bar', 'sec:automod-content': 'sexual', 'eco:daily': 5 })));

    // 'sexual' sozinho é o formato antigo: vale para texto e imagem.
    fireEvent.click(screen.getByLabelText('Conteúdo sexual: texto'));
    save('Verificação de conteúdo (IA)');
    await waitFor(() => expect(saveMap).toHaveBeenLastCalledWith('settings', { 'eco:daily': 5, 'sec:automod-content': 'sexual:image' }));
  });
  it('ModulesSection hides the module switches from the guild owner', () => {
    renderSection(<ModulesSection />);
    expect(screen.queryByText('Módulos do bot')).toBeNull();
    expect(screen.getByText('Categorias de tickets')).toBeTruthy();
  });
  it('ModulesSection lets support turn a module off, keeping the ones already off', async () => {
    renderSection(<ModulesSection />, {
      ...ctx,
      data: { ...data, guild: { ...data.guild, accessLevel: 'support' }, config: { disabled_modules: ['Facs'] } },
    });
    expect((screen.getByLabelText(/^Facs/) as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByLabelText(/^Tickets/));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));
    expect(await screen.findByText('Alterações salvas.')).toBeTruthy();
    expect(ctx.saveModules).toHaveBeenCalledWith(['Tickets', 'Facs']);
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
