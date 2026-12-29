import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import { vi } from 'vitest';
import type { GuildConfigResponse } from '../api';
import type { DashboardContext } from '../dashboardContext';

export function fakeContext(config: Record<string, Record<string, unknown>> = {}, extra: Partial<DashboardContext> = {}): DashboardContext {
  return {
    guildId: 'g1',
    data: { guild: { id: 'g1', name: 'Aurora', accessLevel: 'owner', canManageAccess: true }, config, collections: {}, health: {} } as unknown as GuildConfigResponse,
    configMap: (key) => config[key] ?? {},
    channels: [{ id: 'c1', name: 'geral', type: 'TEXT', canSend: true }, { id: 'c2', name: 'avisos', type: 'TEXT', canSend: false }, { id: 'v1', name: 'Call', type: 'VOICE', canSend: true }, { id: 'k1', name: 'Atendimento', type: 'CATEGORY', canSend: true }],
    roles: [{ id: 'r1', name: 'Moderador', color: 0x5865f2 }],
    accessMap: { users: [], roles: [] },
    setAccessMap: vi.fn(),
    moduleOn: () => true,
    saveMap: vi.fn().mockResolvedValue(undefined),
    saveModules: vi.fn().mockResolvedValue(undefined),
    mutateCollection: vi.fn().mockResolvedValue(undefined),
    runAction: vi.fn().mockResolvedValue('Feito pelo bot.'),
    reload: vi.fn().mockResolvedValue(undefined),
    ...extra,
  };
}

export function renderSection(ui: ReactNode, context: DashboardContext = fakeContext()) {
  return render(<MemoryRouter><Routes><Route path="/" element={<Outlet context={context} />}><Route index element={ui} /></Route></Routes></MemoryRouter>);
}
