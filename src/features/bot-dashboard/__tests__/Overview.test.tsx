import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { GuildConfigResponse, GuildInfo } from '../api';
import { Overview } from '../Overview';

const info: GuildInfo = {
  icon: 'abc', online: true, lastSeenAt: '2026-12-28T20:00:00Z', ownerId: '111', ownerName: 'maria', ownerAvatar: 'https://cdn.discordapp.com/avatars/111/foto.png', members: 1234, joinedAt: '2026-05-02T12:00:00Z',
  admin: true, botName: 'Principal', botUserId: '222', startedAt: '2026-12-28T19:00:00Z',
  build: { clientName: 'Colômbia', version: '2026-12-28T18:00:00Z', outdated: false }, access: { users: ['ana'], roles: ['Staff'] },
};
const render = (over: Partial<GuildInfo> = {}) => renderToStaticMarkup(<MemoryRouter><Overview data={{
  guild: { id: 'g1', name: '👑 Colômbia', accessLevel: 'support', canManageAccess: true }, info: { ...info, ...over },
  config: { disabled_modules: ['Sales', 'Facs'] }, channels: [], roles: [], health: { channelCount: 18, roleCount: 9 }, collections: {},
} satisfies GuildConfigResponse} /></MemoryRouter>);

describe('Overview', () => {
  it('shows who owns the guild, which bot is there and who can configure it', () => {
    const html = render();
    for (const text of ['icons/g1/abc.webp', 'avatars/111/foto.png?size=64', 'maria', '1.234', '02/05/2026', 'Principal', 'Administrador', 'Atualizado', 'Dono, ana', 'Cargos: Staff', 'Tickets', '18 canais', 'Bot online']) {
      expect(html).toContain(text);
    }
    // CTAs route to the section pages, not dead hash anchors
    expect(html).not.toContain('href="#');
  });

  it('says when the owner is unknown', () => {
    expect(render({ ownerId: null, ownerName: null, ownerAvatar: null })).toContain('<dt>Dono</dt><dd>Não informado');
  });

  it('explains a bot whose jar is too old to publish anything', () => {
    const html = render({ online: false, icon: null, members: null, joinedAt: null, admin: null, build: { clientName: null, version: null, outdated: true } });
    for (const text of ['👑', 'Bot sem sinal', 'Desatualizado', 'Antiga, sem data', 'atualize o jar', 'Não informado']) expect(html).toContain(text);
  });
});
