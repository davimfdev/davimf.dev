// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DiscordText } from '../DiscordText';
import { CommandsSection } from '../sections/CommandsSection';
import { MembersSection } from '../sections/MembersSection';
import { fakeContext, renderSection } from './context';

afterEach(cleanup);

const ANA = '100000000000000001';
const commands = [
  { name: 'avisar', description: 'Avisa um membro.', quiet: true, options: [{ type: 6, name: 'usuario', description: 'Quem', required: true }, { type: 3, name: 'motivo', description: 'Por quê' }] },
  { name: 'canal', description: 'Canal', quiet: false, options: [{ type: 1, name: 'trancar', description: 'Tranca o canal.' }] },
];
const panel = (text: string, extra: unknown[] = []) => ({ type: 'messages', names: { [ANA]: 'Ana' }, waiting: null, messages: [{ id: '200000000000000001', content: '', files: {}, public: false,
  components: [{ type: 17, id: 1, accent_color: 0xffaa00, components: [{ type: 10, id: 2, content: text }, ...extra] }] }] });

/** Um bot de mentira: responde cada pedido e guarda o que recebeu. */
function bot(answers: Record<string, unknown>) {
  const runAction = vi.fn(async (kind: string) => {
    const answer = answers[kind];
    if (answer instanceof Error) throw answer;
    return JSON.stringify(answer);
  });
  const context = fakeContext({}, { runAction });
  context.data = { ...context.data, info: { online: true } } as never;
  return { context, runAction };
}

describe('members', () => {
  const row = { id: ANA, name: 'Ana', username: 'ana', left: false, xp: 1200, level: 7, money: 5000, callMs: 5_400_000, inCall: true };
  const members = { rows: [row], total: 1, pageSize: 25, xpOn: true, moneyOn: true, currency: 'Moedas' };
  const member = { ...row, xpOn: true, moneyOn: true, currency: 'Moedas', levelInto: 10, levelNeeded: 100, xpRank: 1, cash: 2000, bank: 3000, moneyRank: 2, callTotalMs: 9e6, callRank: 1, mutedText: true, mutedVoice: false, roles: ['r1'], warns: 1, cases: [] };

  it('shows XP, money and call time and runs a command on the chosen member', async () => {
    const { context, runAction } = bot({ members, member, commands, command: panel(`<@${ANA}> foi **avisado**.`) });
    renderSection(<MembersSection />, context);
    const line = (await screen.findByRole('button', { name: /Ana/ })).closest('tr')!;
    expect(line.textContent).toContain('1.200 XP');
    expect(line.textContent).toContain('5.000');
    expect(line.textContent).toContain('1h 30min');

    await userEvent.click(within(line).getByRole('button'));
    expect(await screen.findByText(/2\.000 na mão/)).toBeTruthy();
    expect(screen.getByText(/Mutado no chat/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /canal trancar/ })).toBeNull();

    await userEvent.click(await screen.findByRole('button', { name: /\/avisar/ }));
    await userEvent.type(screen.getByLabelText('motivo'), 'spam');
    await userEvent.click(screen.getByRole('button', { name: /Executar/ }));
    expect(await screen.findByText('avisado')).toBeTruthy();
    expect(screen.getByText('@Ana')).toBeTruthy();
    expect(runAction).toHaveBeenCalledWith('command', { name: 'avisar', options: JSON.stringify({ usuario: ANA, motivo: 'spam' }) });
    await waitFor(() => expect(runAction.mock.calls.filter(([kind]) => kind === 'member')).toHaveLength(2));
  });

  it('adds and removes only the roles that the bot lets this person manage', async () => {
    const { context, runAction } = bot({ members, member: { ...member, roles: ['r1', 'r3'], editableRoles: ['r1', 'r2'] }, commands, command: panel('Cargo alterado.') });
    context.roles = [{ id: 'r1', name: 'Moderador' }, { id: 'r2', name: 'Evento' }, { id: 'r3', name: 'Dono' }] as never;
    renderSection(<MembersSection />, context);
    await userEvent.click(await screen.findByRole('button', { name: /Ana/ }));

    await userEvent.click(await screen.findByRole('button', { name: 'Remover Moderador' }));
    expect(runAction).toHaveBeenCalledWith('command', { name: 'removecargo', options: JSON.stringify({ usuario: ANA, cargo: 'r1' }) });
    expect(screen.queryByRole('button', { name: 'Remover Dono' })).toBeNull();
    expect(await screen.findByText('Cargo alterado.')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: /^Adicionar cargo/ }));
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Evento']);
    await userEvent.click(screen.getByRole('option', { name: 'Evento' }));
    expect(runAction).toHaveBeenCalledWith('command', { name: 'addcargo', options: JSON.stringify({ usuario: ANA, cargo: 'r2' }) });
    await waitFor(() => expect(runAction.mock.calls.filter(([kind]) => kind === 'member')).toHaveLength(3));
  });

  it('explains when the bot is offline instead of asking it', () => {
    const { context, runAction } = bot({});
    context.data = { ...context.data, info: { online: false } } as never;
    renderSection(<MembersSection />, context);
    expect(screen.getByText('O bot está offline')).toBeTruthy();
    expect(runAction).not.toHaveBeenCalled();
  });
});

describe('commands', () => {
  it('needs a channel, then follows buttons and forms', async () => {
    const button = { type: 1, id: 3, components: [{ type: 2, id: 4, style: 4, label: 'Motivo', custom_id: 'x:motivo' }] };
    const modal = { type: 'modal', id: '300000000000000001', modal: { title: 'Por quê?', components: [{ type: 18, id: 1, label: 'Motivo do bloqueio', component: { type: 4, id: 2, custom_id: 'motivo', style: 1 } }] } };
    const { context, runAction } = bot({ commands, command: panel('Trancar?', [button]), component: modal, modal: panel('Trancado.') });
    renderSection(<CommandsSection />, context);
    await userEvent.click(await screen.findByRole('button', { name: /canal trancar/ }));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: /Executar/ }).disabled).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: /^Canal:/ }));
    await userEvent.click(screen.getByRole('option', { name: '#geral' }));
    await userEvent.click(screen.getByRole('button', { name: /Executar/ }));
    expect(runAction).toHaveBeenCalledWith('command', { name: 'canal trancar', options: '{}', channelId: 'c1' });

    await userEvent.click(await screen.findByRole('button', { name: 'Motivo' }));
    expect(runAction).toHaveBeenCalledWith('component', { messageId: '200000000000000001', customId: 'x:motivo' });
    await userEvent.type(await screen.findByLabelText('Motivo do bloqueio'), 'raid');
    await userEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(runAction).toHaveBeenCalledWith('modal', { modalId: '300000000000000001', values: '{"motivo":"raid"}' });
    expect(await screen.findByText('Trancado.')).toBeTruthy();
    expect(screen.queryByText('Trancar?')).toBeNull();
  });

  it('shows why the bot refused', async () => {
    const { context } = bot({ commands, command: new Error('Você não tem permissão para usar este comando.') });
    renderSection(<CommandsSection />, context);
    await userEvent.click(await screen.findByRole('button', { name: /canal trancar/ }));
    await userEvent.click(screen.getByRole('button', { name: /^Canal:/ }));
    await userEvent.click(screen.getByRole('option', { name: '#geral' }));
    await userEvent.click(screen.getByRole('button', { name: /Executar/ }));
    expect(await screen.findByText('Você não tem permissão para usar este comando.')).toBeTruthy();
  });
});

it('formats Discord text without running anything in it', () => {
  const { container } = renderSection(<DiscordText text={'## Título\n**Cargo** · <@&11111> em <#22222>\n[site](https://davimf.dev) [ruim](javascript:alert(1)) <img src=x onerror=alert(1)>'} />,
    fakeContext({}, { roles: [{ id: '11111', name: 'Moderador' }], channels: [{ id: '22222', name: 'geral', type: 'TEXT', canSend: true }] }));
  expect(container.querySelector('.bd-discord-h2')?.textContent).toBe('Título');
  expect(screen.getByText('@Moderador')).toBeTruthy();
  expect(screen.getByText('#geral')).toBeTruthy();
  expect(screen.getAllByRole('link')).toHaveLength(1);
  expect(container.querySelector('img')).toBeNull();
});
