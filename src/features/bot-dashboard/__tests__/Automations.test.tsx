// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AutomationsSection } from '../Automations';
import { fakeContext, renderSection } from './context';

const item = { off: null };
const catalog = {
  triggers: [
    { ...item, key: 'level_change', label: 'Alguém muda de nível', person: true, fields: ['level', 'product'], placeholders: ['user', 'level'] },
    { ...item, key: 'ticket_open', label: 'Um ticket é aberto', off: 'módulo Tickets desligado', person: true, fields: [], placeholders: ['user'] },
    { ...item, key: 'schedule', label: 'Em uma data e horário', person: false, fields: [], placeholders: ['server'] },
  ],
  fields: [
    { ...item, key: 'level', label: 'Nível da pessoa', type: 'number', kind: 'number', options: [] },
    { ...item, key: 'product', label: 'Produto', type: 'list', kind: 'multi', options: [{ value: 'Ouro, anual', label: 'Ouro, anual' }] },
  ],
  actions: [
    { ...item, key: 'send_message', label: 'Enviar mensagem', person: false, params: [
      { ...item, key: 'channelId', label: 'Canal', kind: 'channel', required: true, max: 0, options: [] },
      { ...item, key: 'text', label: 'Mensagem', kind: 'textarea', required: true, max: 1500, options: [] }] },
    { ...item, key: 'give_xp', label: 'Dar XP', person: true, params: [{ ...item, key: 'amount', label: 'Quantidade de XP', kind: 'number', required: true, max: 100000, options: [] }] },
    { ...item, key: 'wait', label: 'Esperar', person: false, params: [{ ...item, key: 'seconds', label: 'Por quanto tempo', kind: 'duration', required: true, max: 2592000, options: [] }] },
  ],
};
const id = '11111111-1111-4111-8111-111111111111';
const definition = { trigger: 'level_change', schedule: null, cooldownSeconds: 0, conditions: [{ field: 'level', op: 'gte', values: ['10'] }], actions: [{ type: 'give_xp', params: { amount: '50' } }] };
const saved = { id, name: 'Nível 10', state: 'off', definition, nextRunAt: null, lastRun: null };
const list = (automations: unknown[]) => JSON.stringify({ limit: 25, automations, catalog });
const failed = { id: 7, name: 'Nível 10', trigger: 'Alguém muda de nível', userId: '42', test: false, status: 'failed', note: null, at: 1_800_000_000_000, steps: [{ label: 'Dar XP', ok: false, detail: 'O sistema de níveis está desligado.' }] };

/** Responde como o bot: cada pedido com a sua resposta, o resto com a lista. */
function show(answers: Record<string, string | Error> = {}, automations: unknown[] = [saved]) {
  const runAction = vi.fn(async (kind: string) => {
    const answer = answers[kind] ?? (kind === 'automation-runs' ? JSON.stringify({ runs: [] }) : list(automations));
    if (answer instanceof Error) throw answer;
    return answer;
  });
  renderSection(<AutomationsSection />, fakeContext({}, { runAction }));
  return runAction;
}
/** O botão da lista anuncia "rótulo: valor escolhido". */
const picker = (label: string) => screen.getByRole('button', { name: (name) => name.startsWith(`${label}: `) });
const choose = (label: string, option: string) => {
  fireEvent.click(picker(label));
  fireEvent.click(screen.getByRole('option', { name: option }));
};
const sent = (runAction: ReturnType<typeof show>, kind: string) => (runAction.mock.calls as unknown as [string, Record<string, string>][]).filter(([name]) => name === kind).map(([, payload]) => payload);

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('AutomationsSection', () => {
  it('creates an automation with a condition, a wait and two actions', async () => {
    const runAction = show({}, []);
    fireEvent.click(await screen.findByRole('button', { name: 'Nova automação' }));
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: ' Ouro ' } });
    choose('Quando', 'Alguém muda de nível');
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar condição' }));
    choose('Condição 1: o quê', 'Produto');
    fireEvent.click(within(screen.getByRole('group', { name: 'Condição 1' })).getByRole('button', { name: 'Produto: Adicionar…' }));
    fireEvent.click(screen.getByRole('option', { name: 'Ouro, anual' }));

    choose('Ação 1: o que fazer', 'Dar XP');
    fireEvent.change(screen.getByLabelText('Quantidade de XP'), { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar ação' }));
    choose('Ação 2: o que fazer', 'Esperar');
    fireEvent.change(screen.getByLabelText('Por quanto tempo: quantidade'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Subir ação 2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    await screen.findByText(/Automação criada, ainda desligada/);
    const [payload] = sent(runAction, 'automation-save');
    expect(payload.name).toBe('Ouro');
    expect(payload).not.toHaveProperty('id');
    expect(JSON.parse(payload.definition)).toEqual({
      trigger: 'level_change', schedule: null, cooldownSeconds: 0,
      conditions: [{ field: 'product', op: 'any', values: ['Ouro, anual'] }],
      actions: [{ type: 'wait', params: { seconds: '7200' } }, { type: 'give_xp', params: { amount: '50' } }],
    });
  });

  it('keeps what was typed when the bot refuses, and says why', async () => {
    const runAction = show({ 'automation-save': new Error('O canal não existe mais.') });
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Outro nome' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await screen.findByText('O canal não existe mais.');
    expect((screen.getByLabelText('Nome') as HTMLInputElement).value).toBe('Outro nome');
    const [payload] = sent(runAction, 'automation-save');
    expect(payload.id).toBe(id);
    expect(JSON.parse(payload.definition)).toEqual(definition);
  });

  it('asks for the date of a schedule and hides actions that need a person', async () => {
    show({}, []);
    fireEvent.click(await screen.findByRole('button', { name: 'Nova automação' }));
    choose('Quando', 'Em uma data e horário');
    expect(screen.getByLabelText(/Data e horário/).getAttribute('type')).toBe('datetime-local');
    fireEvent.click(picker('Ação 1: o que fazer'));
    expect(screen.queryByRole('option', { name: 'Dar XP' })).toBeNull();
    expect(screen.getByRole('option', { name: 'Enviar mensagem' })).toBeTruthy();
  });

  it('changes the state, duplicates and deletes only after confirming', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    const runAction = show();
    await screen.findByRole('article', { name: 'Nível 10' });
    choose('Situação de Nível 10', 'Em teste');
    await screen.findByText(/nada é feito/);
    expect(sent(runAction, 'automation-state')).toEqual([{ id, state: 'test' }]);
    fireEvent.click(screen.getByRole('button', { name: 'Duplicar Nível 10' }));
    await screen.findByText('Cópia criada, desligada.');
    fireEvent.click(screen.getByRole('button', { name: 'Excluir Nível 10' }));
    expect(sent(runAction, 'automation-delete')).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Excluir Nível 10' }));
    await waitFor(() => expect(sent(runAction, 'automation-delete')).toEqual([{ id }]));
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it('simulates the rule on screen without saving it', async () => {
    const runAction = show({ 'automation-simulate': JSON.stringify({ matched: false, conditions: [false], steps: [{ label: 'Dar XP', ok: true, detail: 'Daria 50 XP para Ana.' }] }) });
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    const simulator = within(screen.getByRole('group', { name: 'Simular' }));
    fireEvent.change(simulator.getByLabelText(/Nível da pessoa/), { target: { value: '3' } });
    fireEvent.click(simulator.getByRole('button', { name: 'Simular' }));
    await simulator.findByText(/não rodaria/);
    expect(simulator.getByText('Não atendidas: condição 1.')).toBeTruthy();
    expect(simulator.getByText(/Daria 50 XP para Ana/)).toBeTruthy();
    expect(JSON.parse(sent(runAction, 'automation-simulate')[0].sample)).toEqual({ level: ['3'] });
    expect(sent(runAction, 'automation-save')).toEqual([]);
  });

  it('shows the history with the reason of each failure and filters by automation', async () => {
    const runAction = show({ 'automation-runs': JSON.stringify({ runs: [failed] }) });
    const history = within(await screen.findByRole('region', { name: 'Histórico' }));
    expect(await history.findByText(/O sistema de níveis está desligado/)).toBeTruthy();
    expect(history.getByText(/Com erro/)).toBeTruthy();
    choose('Automação no histórico', 'Nível 10');
    await waitFor(() => expect(sent(runAction, 'automation-runs').at(-1)).toEqual({ id }));
  });
});
