import { describe, expect, it } from 'vitest';
import { buildGuildHealth, validateChannel, validateRole } from '../snapshots';

describe('Discord snapshots', () => {
  it('requires view and send permission for a sending channel', () => {
    expect(validateChannel({ channelId: 'c1', type: 'TEXT', botCanView: true, botCanSend: false }, true))
      .toMatchObject({ ok: false, code: 'CHANNEL_CANNOT_SEND' });
  });

  it('rejects a voice channel for text output', () => {
    expect(validateChannel({ channelId: 'c1', type: 'VOICE', botCanView: true, botCanSend: true }, true))
      .toMatchObject({ ok: false, code: 'CHANNEL_TYPE_INVALID' });
  });

  it('accepts only a voice channel where one is needed', () => {
    const channel = { channelId: 'c1', botCanView: true, botCanSend: true };
    expect(validateChannel({ ...channel, type: 'VOICE' }, false, true)).toEqual({ ok: true });
    expect(validateChannel({ ...channel, type: 'TEXT' }, false, true)).toMatchObject({ ok: false, code: 'CHANNEL_TYPE_INVALID' });
  });

  it('requires assignable roles', () => {
    expect(validateRole({ roleId: 'r1', botCanAssign: false }, true))
      .toMatchObject({ ok: false, code: 'ROLE_NOT_ASSIGNABLE' });
  });

  it('builds the minimum guild health contract', () => {
    const now = Date.now();
    const health = buildGuildHealth({
      botPresent: true,
      lastSeenAt: new Date(now - 2 * 60_000),
      lastConfigReadAt: new Date(now - 60_000),
      channels: [
        { channelId: 'ok', type: 'TEXT', botCanView: true, botCanSend: true },
        { channelId: 'bad', type: 'TEXT', botCanView: true, botCanSend: false },
      ],
      roles: [{ roleId: 'r1', botCanAssign: true }],
      configuredSendingChannelIds: ['bad'],
    });
    expect(health).toMatchObject({
      botPresent: true, channelCount: 2, roleCount: 1,
      inaccessibleConfiguredChannels: ['bad'],
    });
  });
});
