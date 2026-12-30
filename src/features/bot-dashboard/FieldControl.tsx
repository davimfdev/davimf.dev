import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { ColorField } from './ColorField';
import { useDashboardContext } from './dashboardContext';
import { RoleChip } from './RoleChip';
import { SelectField, type SelectOption } from './SelectField';
import { contentCategories, managerLevels, type ConfigField } from './sections/fields';

type ControlProps = { field: ConfigField; id: string; value: unknown; disabled?: boolean; onChange: (value: unknown) => void };

const asList = (value: unknown) => (Array.isArray(value) ? value.map(String) : String(value ?? '').split(',').filter(Boolean));

/** Um campo da configuração, do rótulo ao controle certo para o tipo dele. */
export function FieldControl({ field, id, value, disabled = false, onChange }: ControlProps) {
  const { channels, roles } = useDashboardContext();
  const text = String(value ?? '');
  const label = <><span>{field.label}</span>{field.description && <small>{field.description}</small>}</>;
  const wide = ['textarea', 'escalation', 'content', 'lines', 'csv'].includes(field.kind) ? ' bd-field--wide' : '';
  const box = (control: React.ReactNode) => <div className={`bd-field${wide}`} role="group" aria-label={field.label}>{label}{control}</div>;
  const pick = (options: SelectOption[], none = 'Não definido') => box(
    <SelectField id={id} label={field.label} value={text} disabled={disabled} onChange={onChange}
      options={[
        ...(field.required ? [] : [{ value: '', label: none }]), ...options,
        ...(text && !options.some((option) => option.value === text) ? [{ value: text, label: 'Não encontrado (apagado do Discord?)' }] : []),
      ]} />);
  const many = (options: SelectOption[], missing?: (item: string) => string) => box(
    <MultiSelect id={id} label={field.label} values={asList(value)} options={options} missing={missing} disabled={disabled} max={field.max ?? 25}
      // As listas das coleções são arrays no banco; as da configuração, texto separado por vírgula.
      onChange={(next) => onChange(field.kind === 'roles' || field.kind === 'multi' ? next : next.join(','))} />);
  const channelsOf = (type: string, prefix = '') => channels.filter((item) => item.type === type).map((item) => ({ value: item.id, label: prefix + item.name }));
  const roleOptions = (prefix = '') => roles.map((role) => ({ value: prefix + role.id, label: role.name, role }));

  switch (field.kind) {
    case 'boolean': return <label className="bd-toggle" htmlFor={id}>
      <span><strong>{field.label}</strong>{field.description && <small>{field.description}</small>}</span>
      <input id={id} type="checkbox" checked={Boolean(value)} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
    </label>;
    case 'select': return box(<SelectField id={id} label={field.label} value={text} options={field.options ?? []} disabled={disabled} onChange={onChange} />);
    case 'channel': return pick(channels.filter((item) => item.type === 'TEXT').map((item) => ({
      value: item.id, label: `#${item.name}${item.canSend ? '' : ' · o bot não pode escrever'}`,
    })));
    case 'voice': return pick(channelsOf('VOICE'));
    case 'category': return pick(channelsOf('CATEGORY'));
    case 'role': return pick(roleOptions());
    case 'channels': return many(channels.filter((item) => item.type === 'TEXT').map((item) => ({ value: item.id, label: `#${item.name}` })));
    case 'voices': return many(channelsOf('VOICE'));
    case 'categories': return many(channelsOf('CATEGORY'));
    case 'roles': return many(roleOptions());
    case 'multi': return many(field.options ?? []);
    case 'principals': return many([...managerLevels, ...roleOptions('role:')]);
    case 'whitelist': return box(<>
      <MultiSelect id={id} label={field.label} values={asList(value)} options={roleOptions('role:')} disabled={disabled} placeholder="Adicionar cargo…"
        missing={(item) => (item.startsWith('user:') ? `Pessoa ${item.slice(5)}` : 'Cargo apagado')} onChange={(next) => onChange(next.join(','))} />
      <AddUser disabled={disabled} onAdd={(user) => onChange([...new Set([...asList(value), `user:${user}`])].join(','))} />
    </>);
    case 'duration': return box(<DurationInput id={id} label={field.label} seconds={text === '' ? null : Number(value) * (field.unitSeconds ?? 1)} disabled={disabled} required={field.required}
      onChange={(seconds) => onChange(seconds === null ? '' : Math.round(seconds / (field.unitSeconds ?? 1)))} />);
    case 'escalation': return box(<EscalationRules value={text} disabled={disabled} onChange={onChange} />);
    case 'content': return box(<ContentSwitches value={text} disabled={disabled} onChange={onChange} />);
    case 'color': return box(<div className="bd-color">
      <ColorField id={id} label={field.label} value={text || String(field.fallback)} disabled={disabled} onChange={onChange} />
      {text && text.toUpperCase() !== field.fallback && <button type="button" className="bd-link" disabled={disabled} onClick={() => onChange('')}>Voltar à cor padrão</button>}
    </div>);
    default: {
      const shared = { id, value: text, required: field.required, maxLength: field.maxLength, placeholder: field.placeholder, disabled };
      const separator = field.kind === 'csv' ? ',' : '\n';
      return <label className={`bd-field${wide}`} htmlFor={id}>{label}
        {wide
          ? <textarea {...shared} value={field.kind === 'csv' ? text.replace(/, */g, '\n') : text} onChange={(event) => onChange(field.kind === 'textarea' ? event.target.value : event.target.value.replace(/\n/g, separator))} />
          : <input {...shared} type={field.kind === 'number' ? 'number' : field.kind === 'datetime' ? 'datetime-local' : 'text'} min={field.min} max={field.max}
              onChange={(event) => onChange(field.kind === 'number' && event.target.value !== '' ? Number(event.target.value) : event.target.value)} />}
      </label>;
    }
  }
}

function MultiSelect({ id, label, values, options, missing = () => 'Não encontrado', placeholder = 'Adicionar…', max = 25, disabled, onChange }: {
  id: string; label: string; values: string[]; options: SelectOption[]; missing?: (value: string) => string; placeholder?: string; max?: number; disabled: boolean;
  onChange: (values: string[]) => void;
}) {
  const remove = (value: string) => onChange(values.filter((item) => item !== value));
  return <>
    {values.length > 0 && <div className="bd-chip-row">{values.map((value) => {
      const option = options.find((item) => item.value === value);
      return <RoleChip key={value} role={option?.role ?? { id: value, name: option?.label ?? missing(value) }} onRemove={disabled ? undefined : () => remove(value)} />;
    })}</div>}
    <SelectField id={id} label={label} value="" placeholder={values.length >= max ? `Limite de ${max} atingido` : placeholder} disabled={disabled || values.length >= max}
      options={options.filter((option) => !values.includes(option.value))} onChange={(value) => { if (value) onChange([...values, value]); }} />
  </>;
}

function AddUser({ disabled, onAdd }: { disabled: boolean; onAdd: (id: string) => void }) {
  const [user, setUser] = useState('');
  const valid = /^\d{15,20}$/.test(user.trim());
  return <div className="bd-inline">
    <input type="text" inputMode="numeric" aria-label="ID da pessoa" placeholder="ID da pessoa no Discord" value={user} disabled={disabled} onChange={(event) => setUser(event.target.value)} />
    <button type="button" className="bd-button bd-button--quiet" disabled={disabled || !valid} onClick={() => { onAdd(user.trim()); setUser(''); }}><Plus /> Pessoa</button>
  </div>;
}

const units = [{ value: '86400', label: 'dias' }, { value: '3600', label: 'horas' }, { value: '60', label: 'minutos' }, { value: '1', label: 'segundos' }];
const bestUnit = (seconds: number | null) => (seconds ? units.find(({ value }) => seconds % Number(value) === 0)?.value ?? '1' : '3600');

function DurationInput({ id, label, seconds, required, disabled, onChange }: {
  id: string; label: string; seconds: number | null; required?: boolean; disabled: boolean; onChange: (seconds: number | null) => void;
}) {
  const [unit, setUnit] = useState(() => bestUnit(seconds));
  const amount = seconds === null ? '' : seconds / Number(unit);
  return <div className="bd-inline">
    <input id={id} type="number" min={1} step="any" aria-label={`${label}: quantidade`} required={required} value={amount} disabled={disabled}
      onChange={(event) => onChange(event.target.value === '' ? null : Number(event.target.value) * Number(unit))} />
    <SelectField id={`${id}-unit`} label={`${label}: unidade`} value={unit} options={units} disabled={disabled}
      onChange={(next) => { setUnit(next); if (seconds !== null) onChange((seconds / Number(unit)) * Number(next)); }} />
  </div>;
}

const punishments = [
  { value: 'timeout', label: 'Castigo (timeout)' }, { value: 'mute', label: 'Silenciar' }, { value: 'tempban', label: 'Banir por um tempo' },
  { value: 'kick', label: 'Expulsar' }, { value: 'ban', label: 'Banir' },
];
const needsDuration = (action: string) => ['timeout', 'mute', 'tempban'].includes(action);
const unitSeconds: Record<string, number> = { d: 86400, h: 3600, m: 60, s: 1 };
type Rule = { warns: string; action: string; seconds: number | null };

/** "3=timeout:1h30m,5=kick" ↔ linhas da tela; o mesmo texto que o /setup grava. */
export function parseRules(value: string): Rule[] {
  return value.split(',').filter(Boolean).map((part) => {
    const [warns = '', spec = ''] = part.split('=');
    const [action, time = ''] = spec.split(':');
    const seconds = [...time.matchAll(/(\d+)([dhms])/g)].reduce((total, [, amount, unit]) => total + Number(amount) * unitSeconds[unit], 0);
    return { warns: warns.trim(), action: action.trim(), seconds: seconds || null };
  });
}
export function formatRules(rules: Rule[]): string {
  return rules.map(({ warns, action, seconds }) => {
    if (!needsDuration(action)) return `${warns}=${action}`;
    const unit = Object.entries(unitSeconds).find(([, size]) => (seconds ?? 0) % size === 0) ?? ['s', 1];
    return `${warns}=${action}:${seconds ? `${Math.round(seconds / Number(unit[1]))}${unit[0]}` : ''}`;
  }).join(',');
}

function EscalationRules({ value, disabled, onChange }: { value: string; disabled: boolean; onChange: (value: string) => void }) {
  const rules = parseRules(value);
  const update = (index: number, patch: Partial<Rule>) => onChange(formatRules(rules.map((rule, i) => (i === index ? { ...rule, ...patch } : rule))));
  const last = Math.max(0, ...rules.map((rule) => Number(rule.warns) || 0));
  return <div className="bd-rules">
    {rules.length === 0 && <small>Nenhuma punição automática.</small>}
    {rules.map((rule, index) => <div className="bd-rule" key={index} role="group" aria-label={`Regra ${index + 1}`}>
      <input type="number" min={1} max={999} required aria-label="Quantidade de avisos" value={rule.warns} disabled={disabled} onChange={(event) => update(index, { warns: event.target.value })} />
      <span>avisos →</span>
      <SelectField id={`rule-${index}-action`} label="Punição" value={rule.action} options={punishments} disabled={disabled}
        onChange={(action) => update(index, { action, seconds: needsDuration(action) ? rule.seconds ?? 3600 : null })} />
      {needsDuration(rule.action) && <DurationInput id={`rule-${index}-time`} label="Por quanto tempo" seconds={rule.seconds} required disabled={disabled} onChange={(seconds) => update(index, { seconds })} />}
      <button type="button" className="bd-icon-button" aria-label={`Remover regra ${index + 1}`} disabled={disabled} onClick={() => onChange(formatRules(rules.filter((_, i) => i !== index)))}><X /></button>
    </div>)}
    <button type="button" className="bd-button bd-button--quiet" disabled={disabled} onClick={() => onChange(formatRules([...rules, { warns: String(last + (last ? 2 : 3)), action: 'timeout', seconds: 3600 }]))}><Plus /> Adicionar regra</button>
  </div>;
}

const contentKeys = contentCategories.flatMap(({ switches }) => switches.map(({ key }) => key));

function ContentSwitches({ value, disabled, onChange }: { value: string; disabled: boolean; onChange: (value: string) => void }) {
  const saved = value.split(',');
  // Categoria salva sem sufixo é do formato antigo e vale para texto e imagem.
  const on = contentKeys.filter((key) => saved.includes(key) || saved.includes(key.split(':')[0]));
  return <div className="bd-editor-grid">{contentCategories.map(({ id, label, switches }) => <div className="bd-toggle bd-toggle--multi" key={id}>
    <span><strong>{label}</strong></span>
    <div className="bd-switches">{switches.map(({ key, label: target, icon: Icon }) => <label key={key} title={target}>
      <Icon aria-hidden />
      <input type="checkbox" aria-label={`${label}: ${target}`} checked={on.includes(key)} disabled={disabled}
        onChange={(event) => onChange(contentKeys.filter((item) => (item === key ? event.target.checked : on.includes(item))).join(','))} />
    </label>)}</div>
  </div>)}</div>;
}
