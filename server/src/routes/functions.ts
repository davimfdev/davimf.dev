import type { NetlifyHandler } from '../utils/netlifyAdapter';
import type { WebHandler } from '../utils/webAdapter';
import { API_PATHS } from '../../../netlify/functions/lib/integrations/routes';

/**
 * Inventário das antigas Netlify Functions.
 *
 * `paths` reproduz TODAS as URLs que existiam na Netlify:
 *  - `/api/<nome-do-arquivo>` vinha do redirect `/api/* -> /.netlify/functions/:splat`;
 *  - caminhos extras vêm do `export const config = { path: ... }` de cada função,
 *    que na Netlify era uma rota *adicional* (a padrão continuava valendo).
 *
 * Os módulos são carregados sob demanda: várias funções abrem conexão com o Neon
 * no escopo do módulo, e o carregamento tardio mantém o isolamento que a
 * arquitetura serverless dava — uma env var ausente derruba só aquele endpoint.
 */
export type NetlifyStyleRoute = {
  name: string;
  paths: string[];
  load: () => Promise<{ handler: unknown }>;
};

export type WebStyleRoute = {
  name: string;
  paths: string[];
  load: () => Promise<{ default: unknown }>;
};

export const NETLIFY_STYLE_ROUTES: NetlifyStyleRoute[] = [
  { name: 'accounts', paths: ['/api/accounts'], load: () => import('../../../netlify/functions/accounts') },
  { name: 'bot-action', paths: ['/api/bot-action'], load: () => import('../../../netlify/functions/bot-action') },
  { name: 'bot-backups', paths: ['/api/bot-backups'], load: () => import('../../../netlify/functions/bot-backups') },
  { name: 'bot-community', paths: ['/api/bot-community'], load: () => import('../../../netlify/functions/bot-community') },
  { name: 'bot-config-access', paths: ['/api/bot-config-access'], load: () => import('../../../netlify/functions/bot-config-access') },
  { name: 'bot-config-collection', paths: ['/api/bot-config-collection'], load: () => import('../../../netlify/functions/bot-config-collection') },
  { name: 'bot-config-get', paths: ['/api/bot-config-get'], load: () => import('../../../netlify/functions/bot-config-get') },
  { name: 'bot-config-modules', paths: ['/api/bot-config-modules'], load: () => import('../../../netlify/functions/bot-config-modules') },
  { name: 'bot-config-patch', paths: ['/api/bot-config-patch'], load: () => import('../../../netlify/functions/bot-config-patch') },
  { name: 'bot-guilds', paths: ['/api/bot-guilds'], load: () => import('../../../netlify/functions/bot-guilds') },
  { name: 'bot-guilds-list', paths: ['/api/bot-guilds-list'], load: () => import('../../../netlify/functions/bot-guilds-list') },
  { name: 'bot-hosted', paths: ['/api/bot-hosted'], load: () => import('../../../netlify/functions/bot-hosted') },
  { name: 'bot-hosted-manage', paths: ['/api/bot-hosted-manage'], load: () => import('../../../netlify/functions/bot-hosted-manage') },
  { name: 'bot-integrations', paths: ['/api/bot-integrations'], load: () => import('../../../netlify/functions/bot-integrations') },
  { name: 'bot-support', paths: ['/api/bot-support'], load: () => import('../../../netlify/functions/bot-support') },
  { name: 'create-short-url', paths: ['/api/create-short-url'], load: () => import('../../../netlify/functions/create-short-url') },
  { name: 'dashboard-login', paths: ['/api/dashboard-login'], load: () => import('../../../netlify/functions/dashboard-login') },
  { name: 'dashboard-logout', paths: ['/api/dashboard-logout'], load: () => import('../../../netlify/functions/dashboard-logout') },
  { name: 'dashboard-session', paths: ['/api/dashboard-session'], load: () => import('../../../netlify/functions/dashboard-session') },
  { name: 'getAccounts', paths: ['/api/getAccounts'], load: () => import('../../../netlify/functions/getAccounts') },
  { name: 'getTransactions', paths: ['/api/getTransactions'], load: () => import('../../../netlify/functions/getTransactions') },
  { name: 'getUserUrls', paths: ['/api/getUserUrls'], load: () => import('../../../netlify/functions/getUserUrls') },
  { name: 'guild-config-get', paths: ['/api/guild-config-get'], load: () => import('../../../netlify/functions/guild-config-get') },
  { name: 'guild-config-set', paths: ['/api/guild-config-set'], load: () => import('../../../netlify/functions/guild-config-set') },
  { name: 'notes', paths: ['/api/notes'], load: () => import('../../../netlify/functions/notes') },
  { name: 'shorten', paths: ['/api/shorten'], load: () => import('../../../netlify/functions/shorten') },
  { name: 'tasks', paths: ['/api/tasks'], load: () => import('../../../netlify/functions/tasks') },
];

/**
 * Módulo de pagamentos: um único handler cobre `/api/payments/*`, e o roteador
 * interno (netlify/functions/lib/payments/router.ts) decide o subcaminho. Os
 * caminhos ficam listados aqui para o Express registrá-los explicitamente —
 * nada de wildcard engolindo rota nova por acidente.
 */
export const PAYMENTS_PATHS: string[] = [
  '/api/payments/config',
  '/api/payments/products',
  '/api/payments/checkout',
  '/api/payments/orders',
  '/api/payments/orders/:orderId',
  '/api/payments/orders/:orderId/refund-request',
  '/api/payments/pix',
  '/api/payments/card',
  '/api/payments/boleto',
  '/api/payments/subscription',
  '/api/payments/subscriptions',
  '/api/payments/subscription/cancel',
  '/api/payments/status',
  '/api/payments/licenses',
  '/api/payments/payer-profile',
  '/api/payments/webhooks/mercadopago',
  '/api/payments/webhooks/sellers',
  '/api/payments/admin/refund',
];

/** Assinaturas do bot: um handler só, com o roteador em netlify/functions/lib/bot-billing/router.ts. */
export const BOT_PLANS_PATHS: string[] = [
  '/api/bot-plans/catalog',
  '/api/bot-plans/quote',
  '/api/bot-plans/contracts',
  '/api/bot-plans/contracts/quote',
  '/api/bot-plans/contracts/checkout',
  '/api/bot-plans/contracts/modules',
  '/api/bot-plans/contracts/cancel',
  '/api/bot-plans/contracts/resume',
  '/api/bot-plans/contracts/auto-renew',
  '/api/bot-plans/contracts/bot',
  '/api/bot-plans/contracts/servers',
  '/api/bot-plans/admin',
  '/api/bot-plans/admin/history',
  '/api/bot-plans/admin/grant',
  '/api/bot-plans/admin/cancel',
  '/api/bot-plans/admin/link',
  '/api/bot-plans/admin/unlink',
  '/api/bot-plans/admin/adopt',
  '/api/bot-plans/admin/module',
  '/api/bot-plans/admin/settings',
  '/api/bot-plans/admin/promotion',
];

export const WEB_STYLE_ROUTES: WebStyleRoute[] = [
  // API externa das integrações: 404 enquanto INTEGRATIONS_API_ENABLED não for "true".
  { name: 'api-v1', paths: API_PATHS, load: () => import('../../../netlify/functions/api-v1') },
  { name: 'bot-plans', paths: BOT_PLANS_PATHS, load: () => import('../../../netlify/functions/bot-plans') },
  { name: 'payments', paths: PAYMENTS_PATHS, load: () => import('../../../netlify/functions/payments') },
  { name: 'bot-community-live', paths: ['/api/bot-community-live'], load: () => import('../../../netlify/functions/bot-community-live') },
  { name: 'callback', paths: ['/api/callback'], load: () => import('../../../netlify/functions/callback') },
  // `config.path` era "/api/deleteurl"; "/api/delete-url" é o caminho que o
  // UrlShortener.tsx sempre chamou (e que estava 404 na Netlify por causa do hífen).
  { name: 'deleteUrl', paths: ['/api/deleteUrl', '/api/deleteurl', '/api/delete-url'], load: () => import('../../../netlify/functions/deleteUrl') },
  { name: 'exchange-rates', paths: ['/api/exchange-rates'], load: () => import('../../../netlify/functions/exchange-rates') },
  { name: 'expenses', paths: ['/api/expenses'], load: () => import('../../../netlify/functions/expenses') },
  { name: 'fmm-activate', paths: ['/api/fmm-activate'], load: () => import('../../../netlify/functions/fmm-activate') },
  { name: 'fmm-admin-generate', paths: ['/api/fmm-admin-generate'], load: () => import('../../../netlify/functions/fmm-admin-generate') },
  { name: 'fmm-admin-keys', paths: ['/api/fmm-admin-keys'], load: () => import('../../../netlify/functions/fmm-admin-keys') },
  { name: 'fmm-claim', paths: ['/api/fmm-claim'], load: () => import('../../../netlify/functions/fmm-claim') },
  { name: 'fmm-generate', paths: ['/api/fmm-generate'], load: () => import('../../../netlify/functions/fmm-generate') },
  { name: 'fmm-keys', paths: ['/api/fmm-keys'], load: () => import('../../../netlify/functions/fmm-keys') },
  { name: 'fmm-my-keys', paths: ['/api/fmm-my-keys'], load: () => import('../../../netlify/functions/fmm-my-keys') },
  { name: 'fmm-ping', paths: ['/api/fmm-ping'], load: () => import('../../../netlify/functions/fmm-ping') },
  { name: 'fmm-revoke', paths: ['/api/fmm-revoke'], load: () => import('../../../netlify/functions/fmm-revoke') },
  { name: 'fmm-validate', paths: ['/api/fmm-validate'], load: () => import('../../../netlify/functions/fmm-validate') },
  { name: 'get-url', paths: ['/api/get-url'], load: () => import('../../../netlify/functions/get-url') },
  { name: 'getmyurls', paths: ['/api/getmyurls'], load: () => import('../../../netlify/functions/getmyurls') },
  { name: 'logout', paths: ['/api/logout'], load: () => import('../../../netlify/functions/logout') },
  { name: 'refresh', paths: ['/api/refresh'], load: () => import('../../../netlify/functions/refresh') },
  { name: 'register', paths: ['/api/register'], load: () => import('../../../netlify/functions/register') },
  { name: 'request-password-reset', paths: ['/api/request-password-reset'], load: () => import('../../../netlify/functions/request-password-reset') },
  { name: 'reset-password', paths: ['/api/reset-password'], load: () => import('../../../netlify/functions/reset-password') },
  { name: 'ticket-files', paths: ['/api/ticket-files'], load: () => import('../../../netlify/functions/ticket-files') },
  { name: 'ticket-get', paths: ['/api/ticket-get', '/api/ticket'], load: () => import('../../../netlify/functions/ticket-get') },
  { name: 'ticket-store', paths: ['/api/ticket-store'], load: () => import('../../../netlify/functions/ticket-store') },
  { name: 'transactions', paths: ['/api/transactions'], load: () => import('../../../netlify/functions/transactions') },
  { name: 'transfer', paths: ['/api/transfer'], load: () => import('../../../netlify/functions/transfer') },
  // $elfControl: API do app financeiro, servido em elf.davimf.dev. Ver docs/ELFCONTROL.md.
  { name: 'elf-health', paths: ['/api/elf/health'], load: () => import('../../../netlify/functions/elf/health') },
  { name: 'elf-auth-start', paths: ['/api/elf/auth/start'], load: () => import('../../../netlify/functions/elf/auth-start') },
  { name: 'elf-auth-callback', paths: ['/api/elf/auth/callback'], load: () => import('../../../netlify/functions/elf/auth-callback') },
  { name: 'elf-auth-me', paths: ['/api/elf/auth/me'], load: () => import('../../../netlify/functions/elf/auth-me') },
  { name: 'elf-auth-logout', paths: ['/api/elf/auth/logout'], load: () => import('../../../netlify/functions/elf/auth-logout') },
  { name: 'elf-auth-device-start', paths: ['/api/elf/auth/device/start'], load: () => import('../../../netlify/functions/elf/auth-device-start') },
  { name: 'elf-auth-device-approve', paths: ['/api/elf/auth/device/approve'], load: () => import('../../../netlify/functions/elf/auth-device-approve') },
  { name: 'elf-auth-device-poll', paths: ['/api/elf/auth/device/poll'], load: () => import('../../../netlify/functions/elf/auth-device-poll') },
  { name: 'elf-auth-sessions', paths: ['/api/elf/auth/sessions', '/api/elf/auth/sessions/:id'], load: () => import('../../../netlify/functions/elf/auth-sessions') },
  { name: 'elf-auth-devices', paths: ['/api/elf/auth/devices', '/api/elf/auth/devices/:id'], load: () => import('../../../netlify/functions/elf/auth-devices') },
];

export function asNetlifyHandler(module: { handler: unknown }, name: string): NetlifyHandler {
  const handler = module.handler;
  if (typeof handler !== 'function') throw new Error(`Function "${name}" não exporta "handler"`);
  return handler as NetlifyHandler;
}

export function asWebHandler(module: { default: unknown }, name: string): WebHandler {
  const handler = module.default;
  if (typeof handler !== 'function') throw new Error(`Function "${name}" não exporta "default"`);
  return handler as WebHandler;
}

/** Todas as URLs expostas — usado pelo endpoint de diagnóstico e pelos testes. */
export function allRoutePaths(): string[] {
  return [...NETLIFY_STYLE_ROUTES, ...WEB_STYLE_ROUTES].flatMap((route) => route.paths).sort();
}
