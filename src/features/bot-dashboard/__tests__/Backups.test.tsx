// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dashboardApi, type BackupList } from '../api';
import { BackupsSection } from '../Backups';
import { fakeContext, renderSection } from './context';

const backup = {
  id: 'b1', version: 3, trigger: 'scheduled', status: 'ready', storage: 's3', sizeBytes: 2_500_000, counts: { role: 12, channel: 30 }, warnings: ['O emoji x ficou sem a imagem.'],
  error: null, createdAt: '2026-01-02T03:04:05Z',
} as const;
const list = (extra: Partial<BackupList> = {}): BackupList => ({ isOwner: true, backups: [{ ...backup, warnings: [...backup.warnings] }], restores: [], ...extra });
const change = (key: string, extra = {}) => ({ key, kind: key.split(':')[0], op: 'create', name: key, blocked: null, warnings: [], fields: [], ...extra });
const changes = [
  change('role:1', { name: 'Staff' }), change('role:2', { name: 'Dono', op: 'update', blocked: 'Está acima do cargo do bot.' }),
  change('channel:3', { name: 'geral', op: 'update', fields: [{ name: 'name', from: 'hacked', to: 'geral' }] }),
  change('extra-channel:4', { kind: 'channel', name: 'raid', op: 'delete' }),
];

/** Abre a tela com o bot respondendo a comparação e, depois, a prévia. */
async function compare(preview: unknown, data = list()) {
  vi.spyOn(dashboardApi, 'backups').mockResolvedValue(data);
  const runAction = vi.fn<(kind: string, payload?: Record<string, string>) => Promise<string>>(async (kind) => (kind === 'backup-diff' ? JSON.stringify(changes) : kind === 'backup-preview' ? JSON.stringify(preview) : 'Restauração iniciada.'));
  renderSection(<BackupsSection />, fakeContext({}, { runAction }));
  fireEvent.click(await screen.findByRole('button', { name: 'Comparar a versão 3' }));
  await screen.findByText('Diferenças: 4');
  return runAction;
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('BackupsSection', () => {
  it('lists the versions and asks the bot for a new one', async () => {
    vi.spyOn(dashboardApi, 'backups').mockResolvedValue(list());
    const context = fakeContext();
    renderSection(<BackupsSection />, context);
    expect(await screen.findByText('Automático · 2,5 MB · 12 cargos · 30 canais')).toBeTruthy();
    expect(screen.getByText('O emoji x ficou sem a imagem.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Fazer backup agora' }));
    expect(await screen.findByText('Feito pelo bot.')).toBeTruthy();
    expect(context.runAction).toHaveBeenCalledWith('backup-create', {});
    expect(dashboardApi.backups).toHaveBeenCalledTimes(2);
  });

  it('never marks what would be deleted along with the rest, nor what the bot cannot do', async () => {
    const runAction = await compare({ hash: 'h', deletes: 0, steps: [change('role:1')] });
    expect((screen.getByLabelText(/Dono/) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText('Nome: hacked → geral')).toBeTruthy();
    for (const label of ['Cargos', 'Canais e categorias']) fireEvent.click(within(screen.getByRole('group', { name: label })).getByRole('button', { name: 'Marcar todos' }));
    expect((screen.getByLabelText(/raid/) as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Ver prévia (2)' }));
    await screen.findByRole('form', { name: 'Prévia da restauração' });
    expect(runAction).toHaveBeenLastCalledWith('backup-preview', { id: 'b1', keys: 'role:1,channel:3' });
  });

  it('only deletes after the server name is typed, and sends the hash of what was shown', async () => {
    const runAction = await compare({ hash: 'abc', deletes: 1, steps: [{ ...changes[3], because: null }] });
    fireEvent.click(screen.getByLabelText(/raid/));
    fireEvent.click(screen.getByRole('button', { name: 'Ver prévia (1)' }));
    const restore = await screen.findByRole('button', { name: 'Restaurar 1 item' }) as HTMLButtonElement;
    expect(restore.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/1 item será apagado/), { target: { value: 'Aurora' } });
    fireEvent.click(restore);
    await waitFor(() => expect(runAction).toHaveBeenLastCalledWith('backup-restore', { id: 'b1', keys: 'extra-channel:4', hash: 'abc', confirm: 'Aurora' }));
    expect(await screen.findByText('Restauração iniciada.')).toBeTruthy();
    expect(screen.queryByText('Diferenças: 4')).toBeNull();
  });

  it('drops the preview when the choice changes', async () => {
    await compare({ hash: 'h', deletes: 0, steps: [change('role:1')] });
    fireEvent.click(screen.getByLabelText(/Staff/));
    fireEvent.click(screen.getByRole('button', { name: 'Ver prévia (1)' }));
    await screen.findByRole('form', { name: 'Prévia da restauração' });
    fireEvent.click(screen.getByLabelText(/geral/));
    expect(screen.queryByRole('form', { name: 'Prévia da restauração' })).toBeNull();
  });

  it('lets a delegate look but not restore, delete or change the retention', async () => {
    await compare({ hash: 'h', deletes: 0, steps: [change('role:1')] }, list({ isOwner: false }));
    expect(screen.queryByRole('button', { name: /Excluir/ })).toBeNull();
    expect(screen.queryByText('Agenda e retenção')).toBeNull();
    fireEvent.click(screen.getByLabelText(/Staff/));
    fireEvent.click(screen.getByRole('button', { name: 'Ver prévia (1)' }));
    expect(await screen.findByText('Só o dono do servidor pode restaurar.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Restaurar/ })).toBeNull();
  });

  it('shows what went wrong in a restore and saves the retention', async () => {
    vi.spyOn(dashboardApi, 'backups').mockResolvedValue(list({ restores: [{
      id: 'r1', version: 3, status: 'partial', total: 9, done: 9, error: null, createdAt: backup.createdAt, steps: [{ name: 'Staff', status: 'failed', detail: 'Missing Permissions' }],
    }] }));
    const context = fakeContext({ settings: { 'backup:keep': '10' } });
    renderSection(<BackupsSection />, context);
    expect(await screen.findByText('Concluída em parte · 9 de 9 passos')).toBeTruthy();
    expect(screen.getByText('Staff falhou: Missing Permissions')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Guardar por no máximo/), { target: { value: '90' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(context.runAction).toHaveBeenCalledWith('backup-settings', { interval: '24', keep: '10', keepDays: '90' }));
  });
});
