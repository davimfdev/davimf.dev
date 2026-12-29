import { useId, useState, type FormEvent } from 'react';
import { Play } from 'lucide-react';
import { BotScreen } from './BotScreen';
import { useDashboardContext } from './dashboardContext';
import { SearchPicker, useChannelOptions, useMemberSearch } from './pickers';
import { SelectField, type SelectOption } from './SelectField';
import { useBotScreen, type BotCommand, type CommandOption } from './useBotScreen';

const ATTACHMENT = 11;

function OptionInput({ option, value, disabled, onChange, suggest }: {
  option: CommandOption; value: string; disabled: boolean; onChange: (value: string) => void; suggest: (query: string) => Promise<SelectOption[]>;
}) {
  const id = useId();
  const { roles } = useDashboardContext();
  const channels = useChannelOptions(option.channel_types);
  const searchMembers = useMemberSearch();
  const options: SelectOption[] | null = option.choices ? option.choices.map((choice) => ({ value: String(choice.value), label: choice.name }))
    : option.type === 5 ? [{ value: 'true', label: 'Sim' }, { value: 'false', label: 'Não' }]
    : option.type === 7 ? channels
    : option.type === 8 || option.type === 9 ? roles.map((role) => ({ value: role.id, label: role.name, role })) : null;
  if (options) return <SelectField id={id} label={option.name} value={value} disabled={disabled} onChange={onChange}
    placeholder={option.required ? 'Escolha' : 'Não informar'} options={option.required ? options : [{ value: '', label: 'Não informar' }, ...options]} />;
  if (option.type === 6) return <SearchPicker label={option.name} value={null} disabled={disabled} search={searchMembers} onChange={(picked) => onChange(picked?.value ?? '')} />;
  if (option.autocomplete) return <SearchPicker label={option.name} value={null} disabled={disabled} free search={suggest} onChange={(picked) => onChange(picked?.value ?? '')} />;
  const number = option.type === 4 || option.type === 10;
  return <input aria-label={option.name} type={number ? 'number' : 'text'} value={value} disabled={disabled} required={option.required}
    {...(number ? { min: option.min_value, max: option.max_value, step: option.type === 4 ? 1 : 'any' } : { minLength: option.min_length, maxLength: option.max_length })}
    onChange={(event) => onChange(event.target.value)} />;
}

/** Um comando do bot como formulário, com a resposta dele embaixo. `preset`: opções já respondidas pela tela. */
export function CommandForm({ command, preset = {}, onAnswer }: { command: BotCommand; preset?: Record<string, string>; onAnswer?: () => void }) {
  const { runAction } = useDashboardContext();
  const channelId = useId();
  const channels = useChannelOptions([0, 5]);
  const screen = useBotScreen(onAnswer);
  const [values, setValues] = useState<Record<string, string>>(preset);
  const [channel, setChannel] = useState('');
  const visible = command.options.filter(({ name, type }) => !(name in preset) && type !== ATTACHMENT);
  const missing = visible.some(({ name, required }) => required && !values[name]?.trim()) || (!command.quiet && !channel);
  const payload = () => ({ name: command.name, options: JSON.stringify(Object.fromEntries(Object.entries(values).filter(([, value]) => value.trim()))), ...(!command.quiet && { channelId: channel }) });
  const suggest = (focused: string) => async (query: string): Promise<SelectOption[]> => {
    const typed = JSON.stringify(Object.fromEntries(Object.entries({ ...values, [focused]: query }).filter(([, value]) => value.trim())));
    const answer = JSON.parse(await runAction('autocomplete', { ...payload(), options: typed, focused })) as { choices?: Array<{ name: string; value: string | number }> };
    return (answer.choices ?? []).map(({ name, value }) => ({ value: String(value), label: name }));
  };
  const submit = (event: FormEvent) => { event.preventDefault(); if (!missing) void screen.send('command', payload()); };

  return <div className="bd-command">
    <form onSubmit={submit} aria-label={`/${command.name}`}>
      <div className="bd-editor-grid">
        {!command.quiet && <div className="bd-field"><span>Canal *</span><small>Onde o bot vai agir. Respostas públicas aparecem nele.</small>
          <SelectField id={channelId} label="Canal" value={channel} options={channels} placeholder="Escolha o canal" disabled={screen.busy} onChange={setChannel} /></div>}
        {visible.map((option) => <div key={option.name} className="bd-field">
          <span>{option.name}{option.required && ' *'}</span><small>{option.description}</small>
          <OptionInput option={option} value={values[option.name] ?? ''} disabled={screen.busy} suggest={suggest(option.name)}
            onChange={(value) => setValues((prev) => ({ ...prev, [option.name]: value }))} />
        </div>)}
      </div>
      {command.options.some(({ type }) => type === ATTACHMENT) && <p className="bd-discord-small">Para enviar um arquivo do computador, use este comando no Discord. Aqui, informe um link.</p>}
      <div className="bd-bot-row"><button type="submit" className="bd-button bd-button--primary" disabled={screen.busy || missing}><Play /> Executar /{command.name}</button></div>
    </form>
    <BotScreen screen={screen} />
  </div>;
}

/** Lista de comandos; o escolhido abre no próprio lugar. */
export function CommandList({ commands, preset, onAnswer }: { commands: BotCommand[]; preset?: (command: BotCommand) => Record<string, string>; onAnswer?: () => void }) {
  const [openName, setOpenName] = useState('');
  const open = commands.find(({ name }) => name === openName);
  return <ul className="bd-command-list">
    {commands.map(({ name, description }) => <li key={name}>
      <button type="button" aria-expanded={name === openName} onClick={() => setOpenName(name === openName ? '' : name)}><strong>/{name}</strong><small>{description}</small></button>
      {open?.name === name && <CommandForm command={open} preset={preset?.(open)} onAnswer={onAnswer} />}
    </li>)}
  </ul>;
}
