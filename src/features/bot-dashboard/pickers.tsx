import { useEffect, useId, useState } from 'react';
import type { BotComponent } from './useBotScreen';
import { useDashboardContext } from './dashboardContext';
import { SelectField, type SelectOption } from './SelectField';

/** Números do Discord para os tipos de canal que o painel conhece. */
const CHANNEL_TYPES: Record<string, number> = { TEXT: 0, VOICE: 2, CATEGORY: 4, NEWS: 5, STAGE: 13, FORUM: 15, MEDIA: 16 };

export function useChannelOptions(types: number[] = []): SelectOption[] {
  const { channels } = useDashboardContext();
  return channels.filter(({ type }) => !types.length || types.includes(CHANNEL_TYPES[type.toUpperCase()]))
    .map(({ id, name, type }) => ({ value: id, label: type === 'CATEGORY' || type === 'VOICE' ? name : `#${name}` }));
}

/** Campo que busca no bot enquanto a pessoa digita. `free`: aceita também o que não está na lista. */
export function SearchPicker({ label, value, disabled, free = false, search, onChange }: {
  label: string; value: SelectOption | null; disabled?: boolean; free?: boolean;
  search: (query: string) => Promise<SelectOption[]>;
  onChange: (option: SelectOption | null) => void;
}) {
  const id = useId();
  const [query, setQuery] = useState(value?.label ?? '');
  const [options, setOptions] = useState<SelectOption[]>([]);
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!open || (!free && !query.trim())) return;
    let current = true;
    const timer = setTimeout(async () => {
      setNote('Buscando…');
      try {
        const found = await search(query.trim());
        if (!current) return;
        setOptions(found); setActive(0); setNote(found.length ? '' : 'Nada encontrado.');
      } catch { if (current) { setOptions([]); setNote('A busca falhou. Digite de novo.'); } }
    }, 400);
    return () => { current = false; clearTimeout(timer); };
    // `search` muda a cada renderização; só o texto dispara uma busca nova.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, open, free]);

  const pick = (option: SelectOption) => { onChange(option); setQuery(option.label); setOpen(false); setNote(''); };
  return <div className="bd-search" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    <input type="text" role="combobox" aria-label={label} aria-expanded={open && options.length > 0} aria-controls={`${id}-list`} aria-autocomplete="list"
      aria-activedescendant={open && options[active] ? `${id}-${active}` : undefined}
      autoComplete="off" value={query} disabled={disabled} placeholder={free ? 'Digite ou escolha' : 'Digite um nome'}
      onFocus={() => setOpen(true)}
      onChange={(event) => { setQuery(event.target.value); setOpen(true); onChange(free && event.target.value.trim() ? { value: event.target.value.trim(), label: event.target.value } : null); }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') setOpen(false);
        else if (event.key === 'ArrowDown') { event.preventDefault(); setActive((i) => Math.min(i + 1, options.length - 1)); }
        else if (event.key === 'ArrowUp') { event.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
        else if (event.key === 'Enter' && open && options[active]) { event.preventDefault(); pick(options[active]); }
      }} />
    {open && options.length > 0 && <ul id={`${id}-list`} role="listbox" aria-label={label} className="bd-select-list bd-search-list">
      {options.map((option, index) => <li key={option.value} id={`${id}-${index}`} role="option" aria-selected={option.value === value?.value}
        className={`bd-select-option${index === active ? ' is-active' : ''}`} onMouseEnter={() => setActive(index)}
        onMouseDown={(event) => { event.preventDefault(); pick(option); }}>{option.label}</li>)}
    </ul>}
    {open && note && <small role="status">{note}</small>}
  </div>;
}

export function useMemberSearch() {
  const { runAction } = useDashboardContext();
  return async (query: string): Promise<SelectOption[]> => {
    if (!query) return [];
    const { rows } = JSON.parse(await runAction('members', { query })) as { rows: Array<{ id: string; name?: string; username?: string }> };
    return rows.map(({ id, name, username }) => ({ value: id, label: name === username || !username ? name ?? id : `${name} (${username})` }));
  };
}

/** Menu de seleção do bot: opções fixas, membros, cargos ou canais; uma ou várias escolhas. */
export function ValuePicker({ menu, label, values, disabled, onChange }: {
  menu: BotComponent; label: string; values: string[]; disabled?: boolean; onChange: (values: string[]) => void;
}) {
  const id = useId();
  const { roles } = useDashboardContext();
  const channels = useChannelOptions(menu.channel_types);
  const searchMembers = useMemberSearch();
  const [people, setPeople] = useState<Record<string, string>>({});
  const several = (menu.max_values ?? 1) > 1;
  const roleOptions = roles.map((role) => ({ value: role.id, label: role.name, role }));
  const options: SelectOption[] = menu.type === 3 ? (menu.options ?? []).map(({ value, label: text, description }) => ({ value, label: description ? `${text} · ${description}` : text }))
    : menu.type === 6 ? roleOptions : menu.type === 8 ? channels : menu.type === 7 ? roleOptions : [];
  const add = (value: string) => onChange(several ? [...values, value].slice(0, menu.max_values) : [value]);
  const nameOf = (value: string) => people[value] ?? options.find((option) => option.value === value)?.label ?? 'Selecionado';

  return <div className="bd-value-picker">
    {several && values.length > 0 && <div className="bd-chip-row">{values.map((value) => <span key={value} className="bd-role-chip" data-neutral="">
      <span className="bd-role-name">{nameOf(value)}</span>
      <button type="button" className="bd-role-remove" aria-label={`Remover ${nameOf(value)}`} disabled={disabled} onClick={() => onChange(values.filter((item) => item !== value))}>✕</button>
    </span>)}</div>}
    {options.length > 0 && <SelectField id={id} label={label} disabled={disabled || (several && values.length >= (menu.max_values ?? 1))} placeholder={menu.placeholder ?? 'Escolha'}
      value={several ? '' : values[0] ?? ''} options={several ? options.filter(({ value }) => !values.includes(value)) : options} onChange={add} />}
    {(menu.type === 5 || menu.type === 7) && <SearchPicker key={several ? values.length : 'one'} label={menu.type === 7 ? `${label}: membro` : label} disabled={disabled}
      value={!several && values[0] && people[values[0]] ? { value: values[0], label: people[values[0]] } : null} search={searchMembers}
      onChange={(option) => { if (option) { setPeople((prev) => ({ ...prev, [option.value]: option.label })); add(option.value); } else if (!several) onChange([]); }} />}
  </div>;
}
