// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { accessText, newKey, without, type ServerTemplate, type Step } from '../serverTemplate';
import { TemplatesSection } from '../Templates';
import { fakeContext, renderSection } from './context';

const template: ServerTemplate = {
  format: 'basebot-template', version: 1, name: 'Loja', description: 'Vende', logs: true,
  roles: [{ key: 'mod', name: 'Equipe', hoist: true, permissions: [], slots: ['moderador'] }, { key: 'vip', name: 'Vip', hoist: false, permissions: [], slots: [] }],
  categories: [{ key: 'c', name: 'INFO', view: ['mod'], readOnly: false, write: [], channels: [{ key: 'regras', name: 'regras', type: 'text', slots: ['welcome:channel'] }, { key: 'call', name: 'Call', type: 'voice', slots: [] }] }],
  toggles: { 'level:enabled': true }, settings: { 'eco:currency-name': 'ouro' },
  selfRoles: [{ title: 'Escolha', style: 'buttons', unique: false, roles: ['vip'], channel: 'regras' }],
  levelRewards: [{ level: 5, role: 'vip' }], tickets: [{ name: 'Suporte', category: 'c', staff: ['mod'] }], panels: [{ kind: 'ticket-panel', channel: 'regras' }],
};
const steps: Step[] = [
  { id: 'role:mod', action: 'REUSE', name: 'Equipe', targetId: 'r1', target: 'Moderador' }, { id: 'role:vip', action: 'CREATE', name: 'Vip' },
  { id: 'category:c', action: 'CREATE', name: 'INFO' }, { id: 'channel:regras', action: 'CREATE', name: 'regras' }, { id: 'channel:call', action: 'CREATE', name: 'Call' },
  { id: 'logs:all', action: 'CREATE', name: 'Canais de registro', detail: '10' },
  { id: 'panel:ticket-panel', action: 'SKIP', name: 'ticket-panel', detail: 'Precisa do módulo Tickets.' },
];
const library = (extra = {}) => JSON.stringify({ limit: 20, templates: [{ id: 'loja', own: false, template }], ...extra });
const preview = (extra = {}) => JSON.stringify({ template, steps, warnings: [], problems: [], seen: 'abc', ...extra });
const report = (extra = {}) => JSON.stringify({ done: 3, total: 3, failed: 0, items: [], ...extra });
/** Um bot de mentira: a resposta de cada pedido pelo nome dele. */
const bot = (answers: Record<string, string | Error>) => vi.fn(async (kind: string, _payload?: Record<string, string>, onProgress?: (result: string) => void) => {
  if (kind === 'template-apply') onProgress?.(report({ done: 1 }));
  const answer = answers[kind];
  if (answer instanceof Error) throw answer;
  return answer;
});
const show = (runAction: ReturnType<typeof bot>) => { const context = fakeContext({}, { runAction }); renderSection(<TemplatesSection />, context); return context; };
const openLoja = async () => { fireEvent.click(await screen.findByRole('button', { name: 'Ver e personalizar' })); await screen.findByText(/^Vai criar/); };
const payloadOf = (runAction: ReturnType<typeof bot>, kind: string) => runAction.mock.calls.filter(([name]) => name === kind).at(-1)?.[1] as Record<string, string>;

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('template edits', () => {
  it('drops everything that pointed to the removed item', () => {
    const noVip = without(template, 'role:vip');
    expect([noVip.roles.length, noVip.selfRoles, noVip.levelRewards]).toEqual([1, [], []]);
    const noMod = without(template, 'role:mod');
    // Restrito sem cargo nenhum: só administradores, nunca aberto a todos.
    expect(noMod.categories[0].view).toEqual([]);
    expect(noMod.tickets).toEqual([]);
    expect(accessText(noMod, noMod.categories[0])).toBe('Só administradores veem.');
    const noCategory = without(template, 'category:c');
    expect([noCategory.categories, noCategory.tickets, noCategory.panels, noCategory.selfRoles[0].channel]).toEqual([[], [], [], undefined]);
  });

  it('says who sees a channel and never repeats a key', () => {
    expect(accessText(template, template.categories[0])).toBe('Só Equipe vê.');
    expect(accessText(template, { view: ['mod', 'vip'], readOnly: true, write: ['mod'] })).toBe('Só Equipe e Vip veem; só Equipe escreve.');
    expect(accessText(template, {})).toBe('');
    expect(newKey({ ...template, roles: [{ ...template.roles[0], key: 'novo-1' }] })).toBe('novo-2');
  });
});

describe('TemplatesSection', () => {
  it('shows what would be created, then applies exactly what was previewed', async () => {
    const runAction = bot({ templates: library(), 'template-preview': preview(), 'template-apply': report() });
    const context = show(runAction);
    await openLoja();
    expect(screen.getByText('Vai criar 12 canais, 1 categoria e 1 cargo. Nada é apagado.')).toBeTruthy();
    expect(screen.getByText('Precisa do módulo Tickets.')).toBeTruthy();
    expect(runAction.mock.calls.some(([kind]) => kind === 'template-apply')).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Aplicar no servidor' }));
    expect(await screen.findByText('Pronto! O servidor está montado.')).toBeTruthy();
    expect(payloadOf(runAction, 'template-apply')).toMatchObject({ id: 'loja', seen: 'abc', confirm: '0', overwrite: '0', choices: '{}' });
    expect(context.reload).toHaveBeenCalled();
  });

  it('asks the bot again after a change and sends the edited template', async () => {
    const runAction = bot({ templates: library(), 'template-preview': preview() });
    show(runAction);
    await openLoja();
    fireEvent.change(screen.getByLabelText('Nome: canal regras'), { target: { value: 'leia-me' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tirar Vip do modelo' }));
    fireEvent.click(screen.getByLabelText(/^Níveis e XP/));
    // Uma prévia velha não vale para aplicar.
    expect((screen.getByRole('button', { name: 'Aplicar no servidor' }) as HTMLButtonElement).disabled).toBe(true);
    await waitFor(() => expect(runAction.mock.calls.filter(([kind]) => kind === 'template-preview')).toHaveLength(2), { timeout: 3000 });
    const sent = JSON.parse(payloadOf(runAction, 'template-preview').template) as ServerTemplate;
    expect(sent.categories[0].channels[0].name).toBe('leia-me');
    expect([sent.roles.length, sent.toggles]).toEqual([1, {}]);
  });

  it('associates an existing channel', async () => {
    const runAction = bot({ templates: library(), 'template-preview': preview() });
    show(runAction);
    await openLoja();
    fireEvent.click(screen.getByRole('button', { name: /^Usar em regras/ }));
    fireEvent.click(await screen.findByRole('option', { name: '#geral' }));
    await waitFor(() => expect(payloadOf(runAction, 'template-preview').choices).toBe('{"channel:regras":"c1"}'), { timeout: 3000 });
  });

  it('blocks on problems and requires reading the warnings that change who has power', async () => {
    const runAction = bot({ templates: library(), 'template-preview': preview({ warnings: [{ text: 'Moderador passa a ser da equipe.', confirm: true }] }), 'template-apply': report() });
    show(runAction);
    await openLoja();
    const apply = screen.getByRole('button', { name: 'Aplicar no servidor' }) as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/^Li os avisos/));
    expect(apply.disabled).toBe(false);
    fireEvent.click(apply);
    await screen.findByText(/^Pronto!/);
    expect(payloadOf(runAction, 'template-apply').confirm).toBe('1');

    cleanup();
    show(bot({ templates: library(), 'template-preview': preview({ problems: ['O bot precisa da permissão Gerenciar Canais no Discord.'] }) }));
    await openLoja();
    expect(screen.getByRole('alert').textContent).toContain('Gerenciar Canais');
    expect((screen.getByRole('button', { name: 'Aplicar no servidor' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('names what failed and lets the person try again', async () => {
    const failed = report({ failed: 1, items: [{ id: 'panel:ticket-panel', name: 'ticket-panel', action: 'CREATE', status: 'FAILED', message: 'O Discord recusou.' }, { id: 'role:x', name: 'Fora', action: 'SKIP', status: 'SKIPPED' }] });
    show(bot({ templates: library(), 'template-preview': preview(), 'template-apply': failed }));
    await openLoja();
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar no servidor' }));
    expect(await screen.findByText(/^Quase: 1 item não foi feito/)).toBeTruthy();
    const list = within(screen.getByRole('region', { name: 'Aplicar' })).getAllByRole('listitem');
    expect(list.map((item) => item.textContent)).toEqual(['Painel de atendimento: O Discord recusou.']);
    fireEvent.click(screen.getByRole('button', { name: 'Conferir e tentar de novo' }));
    await waitFor(() => expect((screen.getByRole('button', { name: 'Aplicar no servidor' }) as HTMLButtonElement).disabled).toBe(false), { timeout: 3000 });
  });

  it('imports a file through the bot and shows its refusal', async () => {
    const runAction = bot({ templates: library(), 'template-save': new Error('Este arquivo não é um modelo do BaseBot.') });
    show(runAction);
    const input = await screen.findByLabelText('Importar arquivo');
    fireEvent.change(input, { target: { files: [Object.assign(new File(['x'], 'm.json'), { text: async () => '{"a":1}' })] } });
    expect(await screen.findByText('Este arquivo não é um modelo do BaseBot.')).toBeTruthy();
    expect(payloadOf(runAction, 'template-save')).toEqual({ template: '{"a":1}' });
  });

  it('explains a run cut by a restart', async () => {
    show(bot({ templates: library({ run: { name: 'Loja', startedAt: '2026-01-01T00:00:00Z', status: 'interrupted', report: {} } }) }));
    expect(await screen.findByText(/^O bot reiniciou no meio/)).toBeTruthy();
  });
});
