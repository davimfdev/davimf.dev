import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { describeError } from './api';
import { useDashboardContext } from './dashboardContext';
import { FieldControl } from './FieldControl';
import { collectionKeyFor } from './optimistic';
import { collectionFields, type CollectionName, type ConfigField } from './sections/fields';

type Item = Record<string, unknown>;
const NEW = 'new';

/** Lista de itens com criar, editar e excluir; os campos vêm de `collectionFields`. */
export function CollectionEditor({ collection, title, description, empty, limit, itemTitle, itemDetail, children }: {
  collection: CollectionName;
  title: string;
  description?: ReactNode;
  empty: string;
  limit?: number;
  itemTitle: (item: Item) => string;
  itemDetail?: (item: Item) => ReactNode;
  /** Ações extras de cada item, como publicar o painel. */
  children?: (item: Item) => ReactNode;
}) {
  const { data, mutateCollection } = useDashboardContext();
  const headingId = useId();
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const fields: ConfigField[] = collectionFields[collection];
  const items = (data.collections[collectionKeyFor(collection) ?? ''] ?? []) as Item[];
  const full = limit !== undefined && items.length >= limit;

  const run = async (done: string, action: () => Promise<unknown>) => {
    setBusy(true); setMessage('');
    try { await action(); setOpen(null); setMessage(done); }
    catch (error) { setMessage(describeError(error, fields)); }
    finally { setBusy(false); }
  };

  return <section className="bd-editor bd-collection" aria-labelledby={headingId}>
    <header><div><h2 id={headingId}>{title}</h2>{description && <small>{description}</small>}</div><span>{items.length}{limit ? ` de ${limit}` : ''}</span></header>
    <div className="bd-collection-list">
      {items.length === 0 && open !== NEW && <p className="bd-collection-empty">{empty}</p>}
      {items.map((item) => {
        const id = String(item.id);
        const name = itemTitle(item);
        return <article className="bd-collection-item" key={id} aria-label={name}>
          <div className="bd-item-row">
            <div className="bd-item-heading"><strong>{name}</strong>{itemDetail && <small>{itemDetail(item)}</small>}</div>
            <div className="bd-item-actions">
              <button type="button" className="is-quiet" aria-expanded={open === id} disabled={busy} onClick={() => { setMessage(''); setOpen(open === id ? null : id); }}><Pencil /> Editar</button>
              <button type="button" className="is-danger" aria-label={`Excluir ${name}`} disabled={busy} onClick={() => {
                if (window.confirm(`Excluir "${name}"? Isso não pode ser desfeito.`)) void run('Item excluído.', () => mutateCollection(collection, 'DELETE', {}, id));
              }}><Trash2 /></button>
            </div>
          </div>
          {open === id && <ItemForm fields={fields} item={item} busy={busy} submitLabel="Salvar" onCancel={() => setOpen(null)}
            onSubmit={(draft) => run('Item atualizado.', () => mutateCollection(collection, 'PATCH', draft, id))} />}
          {children?.(item)}
        </article>;
      })}
      {open === NEW && <article className="bd-collection-item" aria-label="Novo item">
        <div className="bd-item-heading"><strong>Novo item</strong></div>
        <ItemForm fields={fields} item={{}} busy={busy} submitLabel="Criar" onCancel={() => setOpen(null)} onSubmit={(draft) => run('Item criado.', () => mutateCollection(collection, 'POST', draft))} />
      </article>}
    </div>
    <div className="bd-card-actions">
      {open !== NEW && <button type="button" className="bd-button bd-button--quiet" disabled={busy || full} onClick={() => { setMessage(''); setOpen(NEW); }}><Plus /> {full ? `Limite de ${limit} atingido` : 'Adicionar'}</button>}
      <span role="status">{message}</span>
    </div>
  </section>;
}

function ItemForm({ fields, item, busy, submitLabel, onSubmit, onCancel }: {
  fields: ConfigField[]; item: Item; busy: boolean; submitLabel: string; onSubmit: (draft: Item) => Promise<void>; onCancel: () => void;
}) {
  const formId = useId();
  const [draft, setDraft] = useState<Item>(() => Object.fromEntries(fields.map((field) => [field.key, item[field.key] ?? field.fallback ?? (field.kind === 'boolean' ? false : field.kind === 'roles' ? [] : '')])));
  const visible = fields.filter((field) => !field.showIf || field.showIf((key) => draft[key]));
  const submit = (event: FormEvent) => { event.preventDefault(); void onSubmit(draft); };
  return <form onSubmit={submit}>
    <div className="bd-editor-grid">{visible.map((field) => <FieldControl key={field.key} id={`${formId}-${field.key}`} field={field} value={draft[field.key]} disabled={busy}
      onChange={(value) => setDraft((current) => ({ ...current, [field.key]: value }))} />)}</div>
    <footer><button type="button" className="is-quiet" disabled={busy} onClick={onCancel}>Cancelar</button><button type="submit" disabled={busy}>{busy ? 'Salvando…' : submitLabel}</button></footer>
  </form>;
}
