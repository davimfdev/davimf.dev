import { useId, useState, type FormEvent } from 'react';
import type { LucideIcon } from 'lucide-react';
import { SelectField, type SelectOption } from './SelectField';
import type { RoleOption } from './types';

export type ConfigField = {
  key: string;
  label: string;
  kind: 'channel' | 'role' | 'boolean' | 'number' | 'string' | 'string[]';
  description?: string;
  options?: Array<{ value: string; label: string }>;
  min?: number;
  max?: number;
  maxLength?: number;
  /** Vários botões no mesmo cartão, cada um com sua chave; a chave do campo não é salva. */
  switches?: Array<{ key: string; label: string; icon: LucideIcon }>;
};

// O bot guarda listas como texto separado por vírgula; na tela é um item por linha.
const cleanList = (value: unknown) => String(value ?? '').split(',').map((item) => item.trim()).filter(Boolean).join(',');

type SnapshotOption = { id: string; name: string };

export function ConfigMapEditor({ title, description, column, values, fields, channels = [], roles = [], disabled = false, onSave }: {
  title: string;
  description?: string;
  column: 'channels' | 'roles' | 'toggles' | 'settings';
  values: Record<string, unknown>;
  fields: ConfigField[];
  channels?: SnapshotOption[];
  roles?: RoleOption[];
  disabled?: boolean;
  onSave: (column: 'channels' | 'roles' | 'toggles' | 'settings', values: Record<string, unknown>) => Promise<unknown>;
}) {
  const headingId = useId();
  const [draft, setDraft] = useState(values);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  const setValue = (key: string, value: unknown) => setDraft((current) => ({ ...current, [key]: value }));
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setSaving(true); setMessage('');
    // Só os campos deste editor saem do rascunho: outro editor da mesma página pode ter salvado os demais.
    const own = Object.fromEntries(fields.flatMap((field) => field.switches?.map(({ key }) => ({ ...field, key })) ?? [field]).map(({ key, kind }) => [key, kind === 'string[]' && draft[key] !== undefined ? cleanList(draft[key]) : draft[key]]));
    try { await onSave(column, { ...values, ...own }); setMessage('Alterações salvas.'); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Não foi possível salvar.'); }
    finally { setSaving(false); }
  };

  return <section className="bd-editor" aria-labelledby={headingId}>
    <header><div><p>Configuração</p><h2 id={headingId}>{title}</h2>{description && <small>{description}</small>}</div><span>{fields.length} campos</span></header>
    <form onSubmit={submit}>
      <div className="bd-editor-grid">{fields.map((field) => {
        const id = `${column}-${field.key}`;
        const value = draft[field.key];
        if (field.switches) return <div className="bd-toggle bd-toggle--multi" key={field.key}>
          <span><strong>{field.label}</strong></span>
          <div className="bd-switches">{field.switches.map(({ key, label, icon: Icon }) => <label key={key} title={label}>
            <Icon aria-hidden />
            <input type="checkbox" aria-label={`${field.label}: ${label}`} checked={Boolean(draft[key])} disabled={disabled || saving} onChange={(event) => setValue(key, event.target.checked)} />
          </label>)}</div>
        </div>;
        if (field.kind === 'boolean') return <label className="bd-toggle" key={field.key} htmlFor={id}>
          <span><strong>{field.label}</strong>{field.description && <small>{field.description}</small>}</span>
          <input id={id} type="checkbox" checked={Boolean(value)} disabled={disabled || saving} onChange={(event) => setValue(field.key, event.target.checked)} />
        </label>;
        const snapshot = field.kind === 'channel' ? channels : field.kind === 'role' ? roles : undefined;
        if (snapshot || field.options) {
          const opts: SelectOption[] = [{ value: '', label: 'Não definido' }];
          if (field.kind === 'channel') channels.forEach((c) => opts.push({ value: c.id, label: `#${c.name}` }));
          else if (field.kind === 'role') roles.forEach((r) => opts.push({ value: r.id, label: r.name, role: r }));
          field.options?.forEach((o) => opts.push({ value: o.value, label: o.label }));
          return <div className="bd-field" key={field.key}><span>{field.label}</span>{field.description && <small>{field.description}</small>}
            <SelectField id={id} value={String(value ?? '')} options={opts} disabled={disabled || saving} onChange={(next) => setValue(field.key, next)} />
          </div>;
        }
        return <label className="bd-field" key={field.key} htmlFor={id}><span>{field.label}</span>{field.description && <small>{field.description}</small>}
          {field.kind === 'string[]' ? <textarea id={id} value={String(value ?? '').replace(/,[ ]*/g, '\n')} maxLength={field.maxLength} disabled={disabled || saving} onChange={(event) => setValue(field.key, event.target.value.replace(/\n/g, ','))} />
          : <input id={id} type={field.kind === 'number' ? 'number' : 'text'} value={String(value ?? '')} min={field.min} max={field.max} disabled={disabled || saving} onChange={(event) => setValue(field.key, field.kind === 'number' && event.target.value !== '' ? Number(event.target.value) : event.target.value)} />}
        </label>;
      })}</div>
      <footer><span role="status">{message}</span><button type="submit" disabled={disabled || saving}>{saving ? 'Salvando…' : 'Salvar alterações'}</button></footer>
    </form>
  </section>;
}
