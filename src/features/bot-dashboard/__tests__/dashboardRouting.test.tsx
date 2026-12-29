// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter, Routes, Route, Navigate } from 'react-router-dom';

vi.mock('../api', async (importActual) => {
  const actual = await importActual<typeof import('../api')>();
  return { ...actual, dashboardApi: { ...actual.dashboardApi, config: vi.fn(), access: vi.fn(), guilds: vi.fn() } };
});

import { dashboardApi } from '../api';
import BotConfig from '../../../pages/BotConfig';
import { dashboardSections, SectionPage } from '../sections';

afterEach(cleanup);
beforeEach(() => { vi.clearAllMocks(); });

const fakeData = {
  guild: { id: 'g1', name: 'Aurora', accessLevel: 'owner', canManageAccess: false },
  config: { toggles: {} }, channels: [], roles: [],
  info: { icon: null, online: true },
  health: { channelCount: 1, roleCount: 1 }, collections: {},
};

function renderAt(path: string) {
  (dashboardApi.config as ReturnType<typeof vi.fn>).mockResolvedValue(fakeData);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/dashboard/:guildId" element={<BotConfig />}>
          <Route index element={<Navigate to="overview" replace />} />
          {dashboardSections.map((section) => <Route key={section.id} path={section.id} element={<SectionPage key={section.id} section={section} />} />)}
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe('dashboard routing', () => {
  it('renders the security section at /security', async () => {
    renderAt('/dashboard/g1/security');
    expect(await screen.findByRole('heading', { name: 'Anti-raid' })).toBeTruthy();
    expect(screen.queryByText('Punições e avisos')).toBeNull();
    expect(screen.queryByText('Central de configuração')).toBeNull();
  });
  it('redirects the index to overview', async () => {
    renderAt('/dashboard/g1');
    expect(await screen.findByRole('heading', { name: 'Visão geral' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Anti-raid' })).toBeNull();
  });
  it('soft-migrates an old hash deep-link to its section', async () => {
    renderAt('/dashboard/g1#security');
    expect(await screen.findByRole('heading', { name: 'Anti-raid' })).toBeTruthy();
    expect(screen.queryByText('Central de configuração')).toBeNull();
  });
  it('loads config once and stays mounted when navigating between sections', async () => {
    renderAt('/dashboard/g1/overview');
    expect(await screen.findByRole('heading', { name: 'Visão geral' })).toBeTruthy();
    expect(dashboardApi.config).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('link', { name: /Segurança/ }));
    expect(await screen.findByRole('heading', { name: 'Anti-raid' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Visão geral' })).toBeNull();
    expect(dashboardApi.config).toHaveBeenCalledTimes(1);
  });
  it('switches server from the sidebar and keeps the section', async () => {
    const guilds = dashboardApi.guilds as ReturnType<typeof vi.fn>;
    guilds.mockRejectedValueOnce(new Error('fora do ar')).mockResolvedValue([{ id: 'g1', name: 'Aurora' }, { id: 'g2', name: 'Boreal' }]);
    renderAt('/dashboard/g1/security');
    const button = await screen.findByRole('button', { name: 'Servidor atual: Aurora' });
    fireEvent.click(button);
    expect(await screen.findByText(/Não foi possível carregar/)).toBeTruthy();
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(await screen.findByRole('option', { name: 'Boreal' }));
    expect(await screen.findByRole('heading', { name: 'Anti-raid' })).toBeTruthy();
    expect(dashboardApi.config).toHaveBeenLastCalledWith('g2', expect.anything());
  });
});
