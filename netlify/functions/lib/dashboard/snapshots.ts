export type ChannelSnapshot = {
  channelId: string;
  type: string;
  botCanView: boolean;
  botCanSend: boolean;
};

export type RoleSnapshot = { roleId: string; botCanAssign: boolean };
export type ResourceValidation = { ok: true } | { ok: false; code: string };

// Só canal de texto comum: é o único tipo que o /setup oferece e que o bot procura na hora de enviar.
const TEXT_TYPES = new Set(['TEXT', 'GUILD_TEXT']);

export function validateChannel(channel: ChannelSnapshot | undefined, needsSend: boolean, voice = false): ResourceValidation {
  if (!channel) return { ok: false, code: 'CHANNEL_NOT_FOUND' };
  if (voice ? channel.type !== 'VOICE' : !TEXT_TYPES.has(channel.type.toUpperCase())) return { ok: false, code: 'CHANNEL_TYPE_INVALID' };
  if (!channel.botCanView) return { ok: false, code: 'CHANNEL_NOT_VISIBLE' };
  if (needsSend && !channel.botCanSend) return { ok: false, code: 'CHANNEL_CANNOT_SEND' };
  return { ok: true };
}

export function validateRole(role: RoleSnapshot | undefined, needsAssign: boolean): ResourceValidation {
  if (!role) return { ok: false, code: 'ROLE_NOT_FOUND' };
  if (needsAssign && !role.botCanAssign) return { ok: false, code: 'ROLE_NOT_ASSIGNABLE' };
  return { ok: true };
}

export type GuildHealthInput = {
  botPresent: boolean;
  lastSeenAt: Date;
  lastConfigReadAt: Date | null;
  channels: ChannelSnapshot[];
  roles: RoleSnapshot[];
  configuredSendingChannelIds: string[];
};

export type GuildHealth = {
  botPresent: boolean;
  lastSeenAt: string;
  lastConfigReadAt: string | null;
  channelCount: number;
  roleCount: number;
  missingCriticalPermissions: string[];
  inaccessibleConfiguredChannels: string[];
};

export function buildGuildHealth(input: GuildHealthInput): GuildHealth {
  const channelById = new Map(input.channels.map((channel) => [channel.channelId, channel]));
  const inaccessibleConfiguredChannels = input.configuredSendingChannelIds.filter((id) => {
    const channel = channelById.get(id);
    return !channel?.botCanView || !channel.botCanSend;
  });
  const missing = new Set<string>();
  if (input.channels.some((channel) => !channel.botCanView)) missing.add('channel:view');
  if (inaccessibleConfiguredChannels.length > 0) missing.add('channel:send');
  if (input.roles.some((role) => !role.botCanAssign)) missing.add('role:assign');
  return {
    botPresent: input.botPresent,
    lastSeenAt: input.lastSeenAt.toISOString(),
    lastConfigReadAt: input.lastConfigReadAt?.toISOString() ?? null,
    channelCount: input.channels.length,
    roleCount: input.roles.length,
    missingCriticalPermissions: [...missing],
    inaccessibleConfiguredChannels,
  };
}
