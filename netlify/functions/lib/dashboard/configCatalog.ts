export type MapColumn = 'channels' | 'roles' | 'toggles' | 'settings';
export type ConfigRule = {
  value: 'boolean' | 'string' | 'number' | 'channel' | 'role';
  /** Formato exato do texto, igual ao que o bot sabe ler. */
  pattern?: RegExp;
  min?: number;
  max?: number;
  enum?: readonly string[];
  maxLength?: number;
  /** Lista separada por vírgula que só aceita estes itens. */
  listOf?: readonly string[];
  channelNeedsSend?: boolean;
  /** Canal de voz; sem isto, só canal de texto. */
  voice?: boolean;
  roleNeedsAssign?: boolean;
  /** Só o dono e o suporte mudam. */
  ownerOnly?: boolean;
};

const channel = (channelNeedsSend = true): ConfigRule => ({ value: 'channel', channelNeedsSend });
const role = (roleNeedsAssign = true): ConfigRule => ({ value: 'role', roleNeedsAssign });
const boolean: ConfigRule = { value: 'boolean' };
const string: ConfigRule = { value: 'string' };
const nonNegative: ConfigRule = { value: 'number', min: 0, max: 999_999_999 };
const atLeast = (min: number, max = 9999): ConfigRule => ({ value: 'number', min, max });
const text = (maxLength: number): ConfigRule => ({ value: 'string', maxLength });
const matching = (pattern: RegExp): ConfigRule => ({ value: 'string', pattern });
/** Lista de IDs do Discord; 25 é o teto dos menus do /setup. */
const idList = matching(/^\d{5,20}(,\d{5,20}){0,24}$/);
/** Quem pode usar cada área da facção: um nível da gerência ou `role:<id>`. Vazio = só administradores. */
const principals = matching(/^((role:\d{5,20}|lider|sub-lider|gerente-[a-z-]+)(,|$)){0,40}$/);
/** Domínios separados por vírgula. Exige um ponto: bloquear só "com" pegaria quase tudo. */
const domains: ConfigRule = { ...matching(/^[^\s,]+\.[^\s,.]+(,[^\s,]+\.[^\s,.]+)*$/), maxLength: 1000 };
const oneOf = (...values: string[]): ConfigRule => ({ value: 'string', enum: values });
const sensitivity = oneOf('low', 'medium', 'high');
/** Só o bot grava (é a referência de uma mensagem dele); daqui só dá para remover. */
const botOnly = matching(/^$/);

/** Categorias da Moderation API que o bot conhece (ContentCategory no bot); com sufixo onde texto e imagem são separados. */
export const CONTENT_CATEGORIES = [
  'harassment', 'harassment/threatening', 'hate', 'hate/threatening', 'illicit', 'illicit/violent', 'self-harm:text',
  'self-harm/intent:text', 'self-harm/instructions:text', 'sexual:text', 'sexual/minors', 'violence:text', 'violence/graphic:text',
  'self-harm:image', 'self-harm/intent:image', 'self-harm/instructions:image', 'sexual:image', 'violence:image', 'violence/graphic:image',
];

// Listas são texto separado por vírgula: o bot lê settings como texto, e um array o impede de ler a config inteira.

export const CONFIG_RULES: Record<MapColumn, Record<string, ConfigRule>> = {
  channels: { ...Object.fromEntries([
    'log-comandos','log-mensagens','log-entradas','log-saidas','log-membros','log-voz','log-canais',
    'log-cargos','log-servidor','log-bans','log-kicks','log-moderacao','log-formularios','log-loja','log-vip',
    'log-perfil','log-microfone','log-reacoes','log-bots',
    'log-tickets','log-orcamentos','log-vendas','log-farm','log-punicoes','log-hierarquia','log-financeiro',
    'log-acoes','log-pds','log-sets','event-channel','level-notify','welcome:channel',
    'welcome:farewell-channel','acoes-escalacoes','acoes-alinhamentos','verificacao','anti-spam',
    'ticket:feedback-channel','ticket:alert-channel','suggest:channel','birthday:channel','starboard:channel',
  ].map((key) => [key, channel()])), 'tempcall:lobby': { ...channel(false), voice: true } },
  roles: Object.fromEntries([
    'moderador','staff','mutado','nao-verificado','vendedor','lider','sub-lider','gerente-geral',
    'gerente-vendas','gerente-elite','gerente-elite-feminina','gerente-recrutamento','gerente-farm',
    'recrutador','elite','elite-feminina','membro','sem-set','welcome:autorole','quarentena',
  ].map((key) => [key, role()])),
  toggles: { ...Object.fromEntries([
    'mod:dm-on-action','mod:require-reason','sec:automod','sec:automod-warn',
    'sec:automod-block-invites','sec:automod-content-admins','sec:verify','sec:verify-userselect','sec:antiraid','sec:antinuke','sec:antispam','sec:links','sec:qr','sec:roles','sec:bots','fin-lavagem','fin-desmanche','welcome:enabled',
    'welcome:dm','welcome:farewell-enabled','level:enabled','eco:enabled','event:enabled','ticket:ai','ticket:sales',
  ].map((key) => [key, boolean])), 'report:weekly': { ...boolean, ownerOnly: true } },
  settings: {
    'embed-color': matching(/^#[0-9a-fA-F]{6}$/),
    'mod:warn-ttl-days': atLeast(0),
    'mod:escalation': { ...matching(/^\d+=((timeout|tempban|mute):(\d+[smhd])+|kick|ban)(,\d+=((timeout|tempban|mute):(\d+[smhd])+|kick|ban))*$/), maxLength: 200 },
    'sec:automod-warn-per': atLeast(1, 999),
    'sec:automod-window-s': nonNegative,
    'sec:automod-mention-limit': atLeast(1, 50),
    'sec:automod-keywords': text(500), // teto do campo no /setup
    'sec:automod-content': { value: 'string', listOf: CONTENT_CATEGORIES },
    'sec:exempt-roles': string,
    'sec:exempt-channels': string,
    'sec:antiraid-joins': atLeast(2, 999),
    'sec:antiraid-window-s': atLeast(1),
    'sec:antiraid-min-age-days': atLeast(0),
    'sec:antiraid-lock-level': { value: 'string', enum: ['NONE', 'LOW', 'MEDIUM', 'HIGH', 'VERY_HIGH'] },
    'sec:antinuke-max': atLeast(2, 999),
    'sec:antinuke-window-s': atLeast(5),
    'sec:antinuke-whitelist': { ...matching(/^(user|role):\d{5,20}(,(user|role):\d{5,20})*$/), maxLength: 500 },
    // Central de segurança: a primeira ação de cada tipo é o padrão do bot (IncidentType).
    ...Object.fromEntries(['text', 'image', 'link', 'qr', 'roles', 'bots'].map((type) => [`sec:sensitivity-${type}`, sensitivity])),
    'sec:action-text': oneOf('warn', 'delete', 'quarantine', 'review'),
    'sec:action-image': oneOf('warn', 'delete', 'quarantine', 'review'),
    'sec:action-link': oneOf('delete', 'warn', 'quarantine', 'review'),
    'sec:action-qr': oneOf('delete', 'warn', 'quarantine', 'review'),
    'sec:action-spam': oneOf('kick', 'quarantine'),
    'sec:action-nuke': oneOf('strip', 'quarantine'),
    'sec:action-roles': oneOf('review', 'revert'),
    'sec:action-bots': oneOf('review', 'quarantine'),
    'sec:links-blocked': domains,
    'sec:links-allowed': domains,
    'sec:quarantine-minutes': atLeast(10, 40_320),
    'welcome:message': text(1000),
    'welcome:image': botOnly,
    'welcome:farewell-message': text(1000),
    'level:notify': { value: 'string', enum: ['current', 'channel', 'dm', 'off'] },
    'level:ignored-channels': idList,
    'voicetime:include-channels': idList,
    'voicetime:exclude-channels': idList,
    'voicetime:include-categories': idList,
    'voicetime:exclude-categories': idList,
    'eco:currency-name': text(20),
    'eco:currency-emoji': text(60),
    'eco:daily': nonNegative,
    'eco:work-min': nonNegative,
    'eco:work-max': nonNegative,
    'eco:work-cooldown': nonNegative,
    'ticket:panel-message': text(2000),
    'ticket:panel-images': botOnly,
    'ticket:inactive-hours': atLeast(0, 720),
    'ticket:ai-limit': atLeast(0, 100_000),
    'starboard:min': atLeast(1, 99),
    'event:min-interval': atLeast(1, 999_999),
    'event:max-interval': atLeast(1, 999_999),
    'farm-items': matching(/^[^:\n]{1,50}(\n[^:\n]{1,50}){0,24}$/), // um por linha
    'farm-payout-cents': nonNegative,
    'fin-lavagem-pct': atLeast(0, 100),
    'fin-desmanche-pct': atLeast(0, 100),
    'hierarchy-channel-id': botOnly,
    'hierarchy-message-id': botOnly,
    'perm:acoes': principals,
    'perm:financeiro': principals,
    'perm:farm': principals,
    'perm:recrutamento': principals,
    'perm:punicoes': principals,
  },
};

export type ValidationResult = { ok: true } | { ok: false; code: string; field: string };

function valueMatches(rule: ConfigRule, value: unknown): boolean {
  if (rule.value === 'boolean') return typeof value === 'boolean';
  if (rule.value === 'number') return Number.isInteger(value);
  return typeof value === 'string';
}

export function validateMapPatch(column: MapColumn, patch: Record<string, unknown>): ValidationResult {
  for (const [key, value] of Object.entries(patch)) {
    const rule = CONFIG_RULES[column][key];
    if (!rule) return { ok: false, code: 'UNKNOWN_KEY', field: key };
    if (!valueMatches(rule, value)) return { ok: false, code: 'INVALID_TYPE', field: key };
    if (rule.enum && !rule.enum.includes(String(value))) return { ok: false, code: 'INVALID_ENUM', field: key };
    if (typeof value === 'string' && rule.maxLength !== undefined && value.length > rule.maxLength) return { ok: false, code: 'TOO_LONG', field: key };
    if (typeof value === 'string' && rule.pattern && !rule.pattern.test(value)) return { ok: false, code: 'INVALID_FORMAT', field: key };
    if (typeof value === 'string' && rule.listOf && !value.split(',').every((item) => rule.listOf?.includes(item))) return { ok: false, code: 'INVALID_ENUM', field: key };
    if (typeof value === 'number' && ((rule.min !== undefined && value < rule.min) || (rule.max !== undefined && value > rule.max))) {
      return { ok: false, code: 'OUT_OF_RANGE', field: key };
    }
  }
  return { ok: true };
}
