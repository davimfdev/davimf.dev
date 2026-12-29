import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { describeError } from './api';
import { useDashboardContext } from './dashboardContext';
import { FieldControl } from './FieldControl';
import type { Column, MapField } from './sections/fields';

const listSeparator: Record<string, string> = { lines: '\n', csv: ',' };

/** Texto da tela → valor salvo. `undefined` apaga a chave, e o bot volta ao padrão dele. */
function toStored(field: MapField, value: unknown) {
  const separator = listSeparator[field.kind];
  const clean = separator ? [...new Set(String(value ?? '').split(separator).map((item) => item.trim()).filter(Boolean))].join(separator)
    : typeof value === 'string' ? value.trim() : value;
  return clean === '' && !field.keepEmpty ? undefined : clean;
}

/** Cartão com campos de qualquer coluna da configuração. Só o que foi mexido é enviado. */
export function ConfigCard({ title, description, fields, afterSave, children }: {
  title: string;
  description?: ReactNode;
  fields: MapField[];
  /** Roda depois de salvar (ex.: pedir ao bot para aplicar) e devolve uma frase para mostrar. */
  afterSave?: (changes: Record<string, unknown>) => Promise<string | undefined>;
  children?: ReactNode;
}) {
  const { configMap, saveMap, moduleOn } = useDashboardContext();
  const headingId = useId();
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  const stored = (field: MapField) => configMap(field.column)[field.key] ?? field.fallback ?? (field.kind === 'boolean' ? false : '');
  const get = (key: string): unknown => {
    if (key in draft) return draft[key];
    const field = fields.find((item) => item.key === key);
    return field ? stored(field) : configMap('toggles')[key];
  };
  const visible = fields.filter((field) => (!field.module || moduleOn(field.module)) && (!field.showIf || field.showIf(get)));
  const changed = visible.filter((field) => field.key in draft);
  if (!visible.length) return null;

  const submit = async (event: FormEvent) => {
    event.preventDefault(); setSaving(true); setMessage('');
    const changes = Object.fromEntries(changed.map((field) => [field.key, toStored(field, draft[field.key])]));
    try {
      for (const column of new Set(changed.map((field) => field.column)) as Set<Column>) {
        const keys = changed.filter((field) => field.column === column).map((field) => field.key);
        await saveMap(column, Object.fromEntries(keys.map((key) => [key, changes[key]])));
        setDraft((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !keys.includes(key))));
      }
      setMessage('Alterações salvas.');
      if (afterSave) {
        try { const result = await afterSave(changes); if (result) setMessage(`Alterações salvas. ${result}`); }
        catch (error) { setMessage(`Alterações salvas, mas faltou aplicar no Discord: ${describeError(error)}`); }
      }
    } catch (error) { setMessage(describeError(error, fields)); }
    finally { setSaving(false); }
  };

  return <section className="bd-editor" aria-labelledby={headingId}>
    <header><div><h2 id={headingId}>{title}</h2>{description && <small>{description}</small>}</div></header>
    <form onSubmit={submit}>
      <div className="bd-editor-grid">{visible.map((field) => <FieldControl key={field.key} id={`${headingId}-${field.key}`} field={field} value={get(field.key)} disabled={saving}
        onChange={(value) => { setMessage(''); setDraft((current) => ({ ...current, [field.key]: value })); }} />)}</div>
      <footer>
        <span role="status">{message || (changed.length > 0 ? 'Há alterações não salvas.' : '')}</span>
        {changed.length > 0 && !saving && <button type="button" className="is-quiet" onClick={() => { setDraft({}); setMessage(''); }}>Descartar</button>}
        <button type="submit" disabled={saving || changed.length === 0}>{saving ? 'Salvando…' : 'Salvar alterações'}</button>
      </footer>
    </form>
    {children}
  </section>;
}
