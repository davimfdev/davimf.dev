import type { DashboardGuild } from './types';

export class DashboardApiError extends Error {
  constructor(public status: number, public code: string, message: string, public field?: string) { super(message); }
}

const messages: Record<string, string> = {
  REQUIRED: 'preencha este campo.',
  TOO_LONG: 'o texto passou do tamanho permitido.',
  TOO_MANY: 'itens demais.',
  INVALID_TYPE: 'o valor não é válido.',
  INVALID_ENUM: 'escolha uma das opções.',
  INVALID_FORMAT: 'o formato não é aceito pelo bot.',
  OUT_OF_RANGE: 'o número está fora do limite.',
  CHANNEL_NOT_FOUND: 'o canal não foi encontrado neste servidor.',
  CHANNEL_TYPE_INVALID: 'escolha um canal de texto comum.',
  CHANNEL_NOT_VISIBLE: 'o bot não consegue ver este canal.',
  CHANNEL_CANNOT_SEND: 'o bot não pode escrever neste canal.',
  ROLE_NOT_FOUND: 'o cargo não foi encontrado neste servidor.',
  ROLE_NOT_ASSIGNABLE: 'o bot não consegue entregar este cargo. No Discord, coloque o cargo do bot acima dele.',
  LIMIT_REACHED: 'O limite de itens foi atingido.',
  NAME_TAKEN: 'já existe um item com este nome.',
  IN_USE: 'Este item ainda está em uso por algum membro e não pode ser excluído.',
  OWNER_ONLY: 'só o dono do servidor pode fazer isso.',
  TOO_FAST: 'muitos pedidos seguidos. Espere um minuto.',
  MODULE_DISABLED: 'O módulo está desligado neste servidor.',
  INTEGRATIONS_FORBIDDEN: 'Só o dono do servidor e o suporte global gerenciam integrações.',
  INVALID_FIELD: 'o valor não é aceito.',
  WEBHOOK_DISABLED: 'Ligue o webhook e a integração antes de testar.',
  ALREADY_PENDING: 'Este aviso já está na fila.',
  REASON_REQUIRED: 'explique o motivo da mudança.',
  MODULES_BY_SUBSCRIPTION: 'este servidor tem assinatura. Libere módulos pela página Assinaturas.',
  RESOURCE_NOT_FOUND: 'Este item não existe mais. Atualize a página.',
};

/** Frase para mostrar na tela, com o nome do campo quando o erro é dele. */
export function describeError(error: unknown, fields: Array<{ key: string; label: string }> = []): string {
  if (!(error instanceof Error)) return 'Não foi possível concluir.';
  const label = error instanceof DashboardApiError && fields.find(({ key }) => key === error.field)?.label;
  return label ? `${label}: ${error.message}` : error.message.charAt(0).toUpperCase() + error.message.slice(1);
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    ...init,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...init.headers },
  });
  const payload = await response.json().catch(() => ({})) as { error?: { code?: string; message?: string; field?: string } };
  if (!response.ok) throw new DashboardApiError(response.status, payload.error?.code ?? 'REQUEST_FAILED', messages[payload.error?.code ?? ''] ?? payload.error?.message ?? 'Falha na solicitação.', payload.error?.field);
  return payload as T;
}

export type DashboardSession = { userId: string; scopes: string[]; support?: boolean };
export type HostedBot = {
  id: string; botUserId: string; clientName: string; enabled: boolean;
  status: 'online' | 'starting' | 'error' | null; statusDetail: string | null; statusFresh: boolean; guilds: string[];
  /** Parado pela cobrança. `enabled` continua sendo a decisão do suporte. */
  billingSuspended?: boolean;
};
/** `seconds`: quanto tempo fica no ar quando há mais de uma ativa. */
export type BotActivity = { type: string; text: string; active: boolean; seconds: number };
export type HostedBotDetails = Omit<HostedBot, 'id' | 'guilds'> & {
  version: string | null; startedAt: string | null; isPublic: boolean; inviteUrl: string;
  profile: { username: string; avatar: string | null; banner: string | null; description: string; tags: string[] };
  presence: { status: string; activities: BotActivity[] };
  /** `configurable`: o bot já publicou este servidor no painel. */
  guilds: Array<{ id: string; name: string; icon: string | null; members: number | null; admin: boolean; configurable: boolean }>;
};
export type GuildInfo = {
  icon: string | null; online: boolean; lastSeenAt: string | null; ownerId: string | null; ownerName: string | null; ownerAvatar: string | null;
  members: number | null; joinedAt: string | null; admin: boolean | null;
  botName: string | null; botUserId: string | null; startedAt: string | null;
  build?: { clientName: string | null; version: string | null; outdated: boolean };
  access?: { users: string[]; roles: string[] };
};
export type Health = { status?: string; issues?: unknown[]; channelCount?: number; roleCount?: number; [key: string]: unknown };
export type GuildConfigResponse = {
  guild: { id: string; name: string; accessLevel: 'support' | 'owner' | 'delegate'; canManageAccess: boolean };
  info: GuildInfo;
  config: Record<string, unknown>;
  channels: Array<Record<string, unknown>>;
  roles: Array<Record<string, unknown>>;
  health: Health;
  collections: Record<string, unknown[]>;
};

export type IntegrationKey = { id: string; status: 'active' | 'expired' | 'revoked'; createdAt: string; expiresAt: string | null; lastUsedAt: string | null };
export type IntegrationWebhook = { id: string; url: string; events: string[]; enabled: boolean };
export type Integration = {
  id: string; name: string; enabled: boolean; scopes: string[]; allowedRoleIds: string[]; allowedChannelIds: string[];
  ratePerMinute: number; dailyQuota: number; requestsToday: number; keys: IntegrationKey[]; webhooks: IntegrationWebhook[];
};
export type IntegrationsState = { apiEnabled: boolean; scopes: Record<string, string>; events: Record<string, string>; integrations: Integration[] };
export type IntegrationHistory = {
  requests: Array<{ id: string; keyId: string; operation: string; httpStatus: number | null; errorCode: string | null; durationMs: number | null; createdAt: string }>;
  deliveries: Array<{ id: string; webhookId: string; eventType: string; status: 'pending' | 'delivered' | 'failed'; attempts: number; lastStatus: number | null; lastError: string | null; nextAttemptAt: string; createdAt: string }>;
  usage: Array<{ day: string; requests: number }>;
};

export type Backup = {
  id: string; version: number; trigger: 'manual' | 'scheduled' | 'pre-restore'; status: 'running' | 'ready' | 'failed';
  storage: string; sizeBytes: number | null; counts: Record<string, number>; warnings: string[]; error: string | null; createdAt: string;
};
/** `steps`: só os que pedem atenção; `done` conta todos os que já terminaram. */
export type BackupRestore = {
  id: string; version: number; status: 'running' | 'done' | 'partial' | 'failed' | 'interrupted'; total: number; done: number;
  steps: Array<{ name: string; status: 'ok' | 'failed' | 'skipped'; detail: string | null }>; error: string | null; createdAt: string;
};
export type BackupList = { isOwner: boolean; backups: Backup[]; restores: BackupRestore[] };

export type CommunityTotals = {
  members: number | null; joins: number; leaves: number; active: number | null; messages: number; voiceMs: number;
  kept7: { joins: number; kept: number }; kept30: { joins: number; kept: number };
};
/** Nulo = o bot não registrou o dia. `retention`: média dos 7 dias de entradas que completaram uma semana ali. */
export type CommunityPoint = {
  day: string; members: number | null; joins: number | null; leaves: number | null; active: number | null;
  messages: number | null; voiceMs: number | null; retention: number | null;
};
type CommunityChannel = { id: string; messages: number; voiceMs: number };
/** Só dias completos: `to` é ontem. `heat`: [domingo..sábado][hora] = média de [mensagens, ms em call]. */
export type CommunityReport = {
  days: number; from: string; to: string; since: string | null; comparable: boolean;
  coverage: { recorded: number; partial: number };
  points: CommunityPoint[]; previousPoints: CommunityPoint[] | null;
  totals: CommunityTotals; previousTotals: CommunityTotals | null;
  heat: Array<Array<[number, number] | null>>;
  topText: CommunityChannel[]; topVoice: CommunityChannel[];
  invites: { unknown: number; more: number; rows: Array<{ source: string; code: string | null; inviter: string | null; joins: number; stayed: number }> };
  vips: { active: number; before: number; expiring: Array<{ userId: string; plan: string; expiresAt: string }> };
  modules: Record<string, Record<string, number>>;
};
/** `state` é nulo quando o bot ainda não publica isto. Níveis, moedas e tickets só vêm com o sistema ligado. */
export type CommunityLive = {
  online: boolean; updatedAt: string | null;
  state: {
    members: number; ping: number; calls: Array<{ id: string; name: string; count: number; people: string[] }>;
    today: { joins: number; leaves: number; messages: number; voiceMs: number; active: number };
    levels?: Array<[number, number | null, number]>; coins?: number; currency?: string; ticketsOpen?: number; vipNames?: Record<string, string>;
  } | null;
};

export type BotRequest = { status: 'pending' | 'running' | 'done' | 'failed'; result: string | null };

/** Espera o bot responder a um pedido. `pause`: intervalo entre as consultas; curto quando o servidor já segura a resposta.
 * `onProgress`: recebe o andamento de um pedido demorado; cada novidade renova o prazo. */
export async function waitForBot<T extends BotRequest>(read: () => Promise<T>, pause = 2000, onProgress?: (result: string) => void): Promise<T> {
  let last = '';
  // 30s para o bot pegar o pedido; depois disso ele pode levar alguns minutos (o setup cria um canal por vez).
  for (let started = Date.now(); Date.now() - started < 240_000;) {
    await new Promise((resolve) => setTimeout(resolve, last ? Math.max(pause, 1500) : pause));
    const request = await read();
    if (request.status === 'done' || request.status === 'failed') return request;
    if (request.result && request.result !== last) { last = request.result; started = Date.now(); onProgress?.(last); }
    if (request.status === 'pending' && Date.now() - started > 30_000) break;
  }
  throw new Error('O bot não respondeu. Confira se ele está online e atualizado.');
}

export const communityLiveUrl = (guildId: string) => `/api/bot-community-live?guildId=${encodeURIComponent(guildId)}`;

export const dashboardApi = {
  session: () => request<DashboardSession>('/api/dashboard-session'),
  guilds: () => request<DashboardGuild[]>('/api/bot-guilds'),
  syncGuilds: () => request<DashboardGuild[]>('/api/bot-guilds', { method: 'POST' }),
  config: (guildId: string, signal?: AbortSignal) => request<GuildConfigResponse>(`/api/bot-config-get?guildId=${encodeURIComponent(guildId)}`, { signal }),
  community: (guildId: string, days: number, signal?: AbortSignal) => request<CommunityReport>(`/api/bot-community?guildId=${encodeURIComponent(guildId)}&days=${days}`, { signal }),
  communityLive: (guildId: string) => request<CommunityLive>(communityLiveUrl(guildId)),
  patch: (guildId: string, column: string, set: Record<string, unknown>, remove: string[] = []) => request<{ ok: true }>('/api/bot-config-patch', {
    method: 'PATCH', body: JSON.stringify({ guildId, column, set, remove }),
  }),
  access: (guildId: string, signal?: AbortSignal) => request<Record<string, unknown>>(`/api/bot-config-access?guildId=${encodeURIComponent(guildId)}`, { signal }),
  updateAccess: (guildId: string, users: string[], roles: string[]) => request<{ ok: true }>('/api/bot-config-access', {
    method: 'PATCH', body: JSON.stringify({ guildId, users, roles }),
  }),
  updateModules: (guildId: string, disabled: string[], reason: string) => request<{ ok: true; disabled: string[] }>('/api/bot-config-modules', {
    method: 'PATCH', body: JSON.stringify({ guildId, disabled, reason }),
  }),
  hostedBots: () => request<HostedBot[]>('/api/bot-hosted'),
  saveHostedBot: (token: string, clientName: string) => request<{ botUserId: string; botName: string; created: boolean; enabled: boolean }>('/api/bot-hosted', {
    method: 'POST', body: JSON.stringify({ token, clientName }),
  }),
  setHostedBot: (botUserId: string, enabled: boolean) => request<{ ok: true }>('/api/bot-hosted', {
    method: 'PATCH', body: JSON.stringify({ botUserId, enabled }),
  }),
  removeHostedBot: (botUserId: string) => request<{ ok: true }>('/api/bot-hosted', {
    method: 'DELETE', body: JSON.stringify({ botUserId }),
  }),
  hostedBot: (botUserId: string) => request<HostedBotDetails>(`/api/bot-hosted-manage?botUserId=${encodeURIComponent(botUserId)}`),
  manageHostedBot: (botUserId: string, action: string, data: Record<string, unknown>) => request<{ ok: true }>('/api/bot-hosted-manage', {
    method: 'POST', body: JSON.stringify({ ...data, botUserId, action }),
  }),
  createSupportRequest: (guildId: string, kind: 'invite' | 'access') => request<{ id: string }>('/api/bot-support', {
    method: 'POST', body: JSON.stringify({ guildId, kind }),
  }),
  supportRequest: (guildId: string, id: string) => request<BotRequest & { expiresAt: string | null }>(
    `/api/bot-support?guildId=${encodeURIComponent(guildId)}&id=${encodeURIComponent(id)}`),
  createAction: (guildId: string, kind: string, payload: Record<string, string>) => request<{ id: string }>('/api/bot-action', {
    method: 'POST', body: JSON.stringify({ guildId, kind, payload }),
  }),
  backups: (guildId: string) => request<BackupList>(`/api/bot-backups?guildId=${encodeURIComponent(guildId)}`),
  action: (guildId: string, id: string) => request<BotRequest>(`/api/bot-action?guildId=${encodeURIComponent(guildId)}&id=${encodeURIComponent(id)}`),
  integrations: (guildId: string) => request<IntegrationsState>(`/api/bot-integrations?guildId=${encodeURIComponent(guildId)}`),
  integrationHistory: (guildId: string, integrationId: string) => request<IntegrationHistory>(
    `/api/bot-integrations?guildId=${encodeURIComponent(guildId)}&integrationId=${encodeURIComponent(integrationId)}`),
  changeIntegration: (guildId: string, action: string, input: Record<string, unknown>) => request<{ id?: string; key?: string; secret?: string }>('/api/bot-integrations', {
    method: 'POST', body: JSON.stringify({ guildId, action, input }),
  }),
  collection: (guildId: string, collection: string, method: 'POST' | 'PATCH' | 'DELETE', data: Record<string, unknown> = {}, resourceId?: string) =>
    request<Record<string, unknown>>('/api/bot-config-collection', {
      method, body: JSON.stringify({ guildId, collection, resourceId, data }),
    }),
};
