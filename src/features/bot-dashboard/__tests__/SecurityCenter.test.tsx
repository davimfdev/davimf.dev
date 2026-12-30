// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { SecurityCenterSection } from '../sections/SecurityCenterSection';
import type { GuildConfigResponse } from '../api';
import { fakeContext, renderSection } from './context';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const incident = {
  id: 7, type: 'link', label: 'Link suspeito', userId: '100000000000000011', channelId: 'c1', rule: 'Link com sinais de golpe', evidence: 'dlscord[.]com',
  reason: 'imita discord', action: 'Mensagem apagada.', blocked: true, hits: 3, status: 'pending', caseNumber: null, appeal: null, reviewerId: null, note: null,
  reviewedAt: null, createdAt: 1, updatedAt: 1,
};
const center = {
  health: [{ key: 'ai', label: 'Texto e imagens por IA', state: 'degraded', detail: 'A IA está fora do ar: HTTP 429.' }, { key: 'links', label: 'Links suspeitos', state: 'on', detail: '' }],
  aiDownSince: 1, stats: { detected: 12, blocked: 9, waiting: 1 },
  quarantined: [{ userId: '100000000000000011', incidentId: 7, roles: 2, createdAt: 1, expiresAt: null }],
  bots: [], incidents: [incident, { ...incident, id: 6, status: 'dismissed' }], total: 40, page: 0, pageSize: 25, names: { '100000000000000011': 'Ana' },
};

function open(answers: Record<string, string> = {}) {
  const runAction = vi.fn((kind: string) => Promise.resolve(answers[kind] ?? JSON.stringify(center)));
  const data = { ...fakeContext().data, info: { online: true } } as unknown as GuildConfigResponse;
  renderSection(<SecurityCenterSection />, fakeContext({}, { data, runAction }));
  return runAction;
}

describe('security center', () => {
  it('shows what is wrong, the counters and the evidence', async () => {
    open();
    expect((await screen.findByRole('alert')).textContent).toContain('A IA está fora do ar');
    expect(screen.getByText('A IA está fora do ar: HTTP 429.')).toBeTruthy();
    const card = within(screen.getByRole('article', { name: 'Incidente 7' }));
    expect(card.getByText('dlscord[.]com')).toBeTruthy();
    expect(card.getByText(/Ana · #geral/)).toBeTruthy();
    expect(within(screen.getByRole('article', { name: 'Incidente 6' })).queryByRole('button', { name: 'Revisar' })).toBeNull();
  });

  it('filters on the bot and goes back to the first page', async () => {
    const runAction = open();
    fireEvent.click(await screen.findByRole('button', { name: 'Próxima' }));
    await waitFor(() => expect(runAction).toHaveBeenLastCalledWith('security', expect.objectContaining({ page: '1' })));
    fireEvent.click(screen.getByRole('button', { name: 'Ver a fila' }));
    await waitFor(() => expect(runAction).toHaveBeenLastCalledWith('security', { type: '', status: 'queue', days: '90', userId: '', page: '0' }));
  });

  it('sends the decision with the note and reloads', async () => {
    const runAction = open({ 'security-review': 'Encerrado como falso positivo.' });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const card = within(await screen.findByRole('article', { name: 'Incidente 7' }));
    fireEvent.click(card.getByRole('button', { name: 'Revisar' }));
    expect((card.getByRole('button', { name: 'Registrar contestação' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(card.getByLabelText('Observação'), { target: { value: 'era a loja dela' } });
    fireEvent.click(card.getByRole('button', { name: 'Falso positivo' }));
    expect(await screen.findByText('Encerrado como falso positivo.')).toBeTruthy();
    expect(runAction).toHaveBeenCalledWith('security-review', { id: '7', decision: 'dismiss', note: 'era a loja dela' });
    expect(runAction.mock.calls.filter(([kind]) => kind === 'security')).toHaveLength(2);
  });

  it('releases only after confirming', async () => {
    const runAction = open({ 'security-release': 'Quarentena encerrada.' });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(await screen.findByRole('button', { name: 'Liberar' }));
    expect(runAction).toHaveBeenCalledTimes(1);
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Liberar' }));
    expect(await screen.findByText('Quarentena encerrada.')).toBeTruthy();
    expect(runAction).toHaveBeenCalledWith('security-release', { userId: '100000000000000011' });
  });
});
