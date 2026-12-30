import { useOutletContext } from 'react-router-dom';
import type { GuildConfigResponse } from './api';
import type { RoleOption } from './types';

export type DashboardAccessMap = { users: string[]; roles: string[] };

export type ChannelOption = { id: string; name: string; type: string; canSend: boolean };

export type DashboardContext = {
  guildId: string;
  data: GuildConfigResponse;
  configMap: (key: string) => Record<string, unknown>;
  channels: ChannelOption[];
  roles: RoleOption[];
  accessMap: DashboardAccessMap;
  setAccessMap: (next: DashboardAccessMap) => void;
  moduleOn: (module: string) => boolean;
  /** Só as chaves alteradas; `undefined` apaga a chave. */
  saveMap: (column: 'channels' | 'roles' | 'toggles' | 'settings', changes: Record<string, unknown>) => Promise<void>;
  saveModules: (disabled: string[], reason: string) => Promise<void>;
  mutateCollection: (collection: string, method: 'POST' | 'PATCH' | 'DELETE', payload: Record<string, unknown>, resourceId?: string) => Promise<void>;
  /** Pede algo ao bot e devolve a resposta dele; `onProgress` recebe o andamento dos pedidos demorados. */
  runAction: (kind: string, payload?: Record<string, string>, onProgress?: (result: string) => void) => Promise<string>;
  /** Busca a configuração de novo, sem tirar a tela do lugar. */
  reload: () => Promise<void>;
};

export function useDashboardContext(): DashboardContext {
  return useOutletContext<DashboardContext>();
}
