import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import { Layers, Pencil, Plus, ShoppingCart, Trash2 } from 'lucide-react';
import { describeError } from './api';
import { useDashboardContext } from './dashboardContext';
import { SelectField, type SelectOption } from './SelectField';

/** Como a loja automática vende o produto; `stock` nulo é sem limite. Um bot ainda não atualizado não manda isto. */
type Store = { on: boolean; delivery: 'manual' | 'text' | 'keys' | 'role' | 'benefit'; stock?: number | null; keys: number; hasContent: boolean; roleId?: string | null; benefit?: Benefit | null };
/** O que o bot dá sozinho; `days` vazio é permanente. */
type Benefit = { kind: string; ref?: string; from?: string; days?: number; amount?: number; recurring?: boolean };
type Equipment = { key: string; name: string };
type Product = { id: string; name: string; description: string; priceCents: number; store?: Store; variants?: Product[] };
type Category = { id: string; name: string; products: Product[] };
type Catalog = { limit: number; categories: Category[]; equipment?: Equipment[] };
type StoreDraft = { inStore: string; delivery: string; stock: string; content: string; roleId: string } & Partial<BenefitDraft>;
type BenefitDraft = { kind: string; ref: string; from: string; days: string; amount: string; recurring: string };
type ProductDraft = { name: string; price: string; description: string };

const money = (cents: number) => (cents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 });

function stockText({ delivery, stock, keys, hasContent, roleId, benefit }: Store) {
  if (delivery === 'role' && !roleId) return 'falta escolher o cargo';
  if (delivery === 'benefit' && !benefit) return 'falta o benefício';
  if (delivery === 'text' && !hasContent) return 'falta o conteúdo';
  const left = delivery === 'keys' ? keys : stock;
  return left == null ? 'estoque sem limite' : left === 0 ? 'esgotado' : `${left} em estoque`;
}

/** O catálogo do /tabela, de onde saem os itens do /orçamento e da loja. Vive no bot, que confere o preço e os limites. */
export function ProductsSection() {
  const { runAction } = useDashboardContext();
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [busy, setBusy] = useState(true);
  /** O formulário aberto: `id da categoria/id do produto`, `id da categoria/` para um novo ou o id da categoria para renomear. */
  const [open, setOpen] = useState<string | null>(null);
  /** A resposta aparece no cartão em que a pessoa mexeu; `''` é o de nova categoria. */
  const [status, setStatus] = useState({ card: '', text: '' });

  const run = useCallback(async (card: string, kind: string, payload: Record<string, string>, done = '') => {
    setBusy(true); setStatus({ card, text: 'Consultando o bot…' });
    try { setCatalog(JSON.parse(await runAction(kind, payload)) as Catalog); setOpen(null); setStatus({ card, text: done }); }
    catch (reason) { setStatus({ card, text: describeError(reason) }); }
    finally { setBusy(false); }
  }, [runAction]);
  useEffect(() => { void run('', 'catalog', {}); }, [run]);

  const statusOf = (card: string) => (status.card === card ? status.text : '');
  const toggle = (form: string | null) => { setStatus({ card: '', text: '' }); setOpen(form); };
  if (!catalog) return <><p role="status">{status.text}</p>{!busy && <button type="button" className="bd-button bd-button--quiet" onClick={() => void run('', 'catalog', {})}>Tentar de novo</button>}</>;
  const { categories, limit, equipment = [] } = catalog;

  return <>
    {categories.length === 0 && <p className="bd-guidance">Crie uma categoria, como Veículos, e depois os produtos dela. Eles aparecem no /orçamento na hora.</p>}
    {categories.map((category) => {
      const { id, name, products } = category;
      const form = open === id || open?.startsWith(`${id}/`);
      const save = (draft: ProductDraft, productId?: string) => void run(id, 'catalog-product', { ...(productId ? { id: productId } : { categoryId: id }), ...draft }, productId ? 'Produto atualizado.' : 'Produto criado.');
      return <section key={id} className="bd-editor bd-collection" aria-label={name} aria-busy={busy}>
        <header><div><h2>{name}</h2></div><span>{products.length} de {limit}</span></header>
        <div className="bd-collection-list">
          {open === id && <article className="bd-collection-item" aria-label="Renomear categoria"><CategoryForm initial={name} busy={busy} status={statusOf(id)} onCancel={() => toggle(null)}
            onSubmit={(next) => void run(id, 'catalog-category', { id, name: next }, 'Categoria renomeada.')} /></article>}
          {products.length === 0 && open !== `${id}/` && <p className="bd-collection-empty">Nenhum produto nesta categoria.</p>}
          {products.map((product) => {
            const variants = product.variants ?? [];
            const addKey = `${id}/${product.id}/nova`;
            const card = (item: Product, parent?: Product) => {
              const key = `${id}/${item.id}`;
              const storeKey = `${key}/loja`;
              return <>
              <div className="bd-item-row">
                <div className="bd-item-heading"><strong>{item.name}</strong><small>{item.variants?.length ? `${item.variants.length} ${item.variants.length === 1 ? 'variação' : 'variações'}, cada uma com o seu preço` : `R$ ${money(item.priceCents)}`}{item.description && ` · ${item.description}`}</small>
                  {item.store?.on && <small>{item.variants?.length ? 'Na loja' : `${parent ? '' : 'Na loja · '}${stockText(item.store)}`}</small>}</div>
                <div className="bd-item-actions">
                  <button type="button" className="is-quiet" aria-expanded={open === key} disabled={busy} onClick={() => toggle(open === key ? null : key)}><Pencil /> Editar</button>
                  {item.variants && <button type="button" className="is-quiet" aria-expanded={open === addKey} disabled={busy || variants.length >= limit} onClick={() => toggle(open === addKey ? null : addKey)}><Layers /> Variação</button>}
                  {item.store && <button type="button" className="is-quiet" aria-expanded={open === storeKey} disabled={busy} onClick={() => toggle(open === storeKey ? null : storeKey)}><ShoppingCart /> {parent ? 'Entrega' : 'Loja'}</button>}
                  <button type="button" className="is-danger" aria-label={`Excluir ${item.name}`} disabled={busy} onClick={() => {
                    if (window.confirm(`Excluir "${item.name}"${item.variants?.length ? ' e as variações dele' : ''}? Isso não pode ser desfeito.`)) void run(id, 'catalog-product-delete', { id: item.id }, parent ? 'Variação excluída.' : 'Produto excluído.');
                  }}><Trash2 /></button>
                </div>
              </div>
              {open === key && <ProductForm initial={item} busy={busy} status={statusOf(id)} onCancel={() => toggle(null)} onSubmit={(draft) => save(draft, item.id)} />}
              {open === storeKey && item.store && <StoreForm initial={item.store} equipment={equipment} kind={parent ? 'variant' : variants.length ? 'parent' : 'product'} busy={busy} status={statusOf(id)} onCancel={() => toggle(null)}
                onSubmit={(draft) => void run(id, 'catalog-store', { id: item.id, ...draft }, 'Loja atualizada.')}
                onClear={(count) => { if (window.confirm(`Apagar as ${count} chaves que ainda não foram vendidas? Isso não pode ser desfeito.`)) void run(id, 'catalog-keys-clear', { id: item.id }, 'Chaves apagadas.'); }} />}
              </>;
            };
            return <article key={product.id} className="bd-collection-item" aria-label={product.name}>
              {card(product)}
              {(variants.length > 0 || open === addKey) && <div className="bd-variants">
                {variants.map((variant) => <div key={variant.id} role="group" aria-label={`${product.name} ${variant.name}`}>{card(variant, product)}</div>)}
                {open === addKey && <ProductForm busy={busy} status={statusOf(id)} onCancel={() => toggle(null)} onSubmit={(draft) => void run(id, 'catalog-product', { parentId: product.id, ...draft }, 'Variação criada. Escolha a entrega dela no botão Entrega.')} />}
              </div>}
            </article>;
          })}
          {open === `${id}/` && <article className="bd-collection-item" aria-label="Novo produto"><ProductForm busy={busy} status={statusOf(id)} onCancel={() => toggle(null)} onSubmit={save} /></article>}
        </div>
        <div className="bd-card-actions">
          <button type="button" className="bd-button bd-button--quiet" disabled={busy || products.length >= limit} onClick={() => toggle(`${id}/`)}><Plus /> {products.length >= limit ? `Limite de ${limit} atingido` : 'Adicionar produto'}</button>
          <button type="button" className="bd-button bd-button--quiet" disabled={busy} onClick={() => toggle(id)}><Pencil /> Renomear</button>
          <button type="button" className="bd-button is-danger" disabled={busy} onClick={() => {
            if (window.confirm(`Excluir a categoria "${name}"${products.length ? ` e os produtos dela (${products.length})` : ''}? Isso não pode ser desfeito.`)) void run('', 'catalog-category-delete', { id }, 'Categoria excluída.');
          }}><Trash2 /> Excluir categoria</button>
          {!form && <span role="status">{statusOf(id)}</span>}
        </div>
      </section>;
    })}
    <section className="bd-editor" aria-label="Nova categoria" aria-busy={busy}>
      <header><div><h2>Nova categoria</h2></div><span>{categories.length} de {limit}</span></header>
      {categories.length >= limit ? <p className="bd-guidance">Limite de {limit} categorias atingido.</p>
        : <CategoryForm key={categories.length} busy={busy} status={statusOf('')} onSubmit={(name) => void run('', 'catalog-category', { name }, 'Categoria criada.')} />}
    </section>
  </>;
}

function CategoryForm({ initial = '', busy, status, onSubmit, onCancel }: { initial?: string; busy: boolean; status: string; onSubmit: (name: string) => void; onCancel?: () => void }) {
  const id = useId();
  const [name, setName] = useState(initial);
  const submit = (event: FormEvent) => { event.preventDefault(); onSubmit(name.trim()); };
  return <form onSubmit={submit}>
    <div className="bd-field"><label htmlFor={id}>Nome da categoria</label>
      <input id={id} required maxLength={80} autoComplete="off" placeholder="Ex: Veículos" value={name} disabled={busy} onChange={(event) => setName(event.target.value)} /></div>
    <footer><span role="status">{status}</span>{onCancel && <button type="button" className="is-quiet" disabled={busy} onClick={onCancel}>Cancelar</button>}
      <button type="submit" disabled={busy || !name.trim()}>{onCancel ? 'Salvar' : 'Criar categoria'}</button></footer>
  </form>;
}

function ProductForm({ initial, busy, status, onSubmit, onCancel }: { initial?: Product; busy: boolean; status: string; onSubmit: (draft: ProductDraft) => void; onCancel: () => void }) {
  const id = useId();
  const [draft, setDraft] = useState<ProductDraft>({ name: initial?.name ?? '', price: initial ? money(initial.priceCents) : '', description: initial?.description ?? '' });
  const submit = (event: FormEvent) => { event.preventDefault(); onSubmit(draft); };
  return <form onSubmit={submit}>
    <div className="bd-editor-grid">
      <div className="bd-field"><label htmlFor={`${id}-name`}>Nome</label>
        <input id={`${id}-name`} required maxLength={80} autoComplete="off" value={draft.name} disabled={busy} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></div>
      <div className="bd-field"><label htmlFor={`${id}-price`}>Preço (R$)</label>
        <input id={`${id}-price`} required maxLength={20} inputMode="decimal" autoComplete="off" placeholder="1.500,00" value={draft.price} disabled={busy} onChange={(event) => setDraft({ ...draft, price: event.target.value })} /></div>
      <div className="bd-field bd-field--wide"><label htmlFor={`${id}-description`}>Descrição (opcional)</label>
        <input id={`${id}-description`} maxLength={200} autoComplete="off" value={draft.description} disabled={busy} onChange={(event) => setDraft({ ...draft, description: event.target.value })} />
        <small>Aparece no /tabela, junto do preço.</small></div>
    </div>
    <footer><span role="status">{status}</span><button type="button" className="is-quiet" disabled={busy} onClick={onCancel}>Cancelar</button><button type="submit" disabled={busy}>{busy ? 'Salvando…' : 'Salvar'}</button></footer>
  </form>;
}

const DELIVERIES = [
  { value: 'manual', label: 'O vendedor entrega' },
  { value: 'text', label: 'O mesmo conteúdo para todos' },
  { value: 'keys', label: 'Uma chave para cada venda' },
  { value: 'role', label: 'Só o cargo do Discord' },
];
const BENEFIT = { value: 'benefit', label: 'O bot dá um benefício' };
const KINDS = [
  { value: 'vip', label: 'VIP, novo ou renovado' },
  { value: 'upgrade', label: 'Upgrade de VIP' },
  { value: 'role', label: 'Cargo' },
  { value: 'coins', label: 'Moedas da economia' },
  { value: 'item', label: 'Equipamento da economia' },
];
/** As durações que também podem ser assinadas; o bot confere. */
const RECURRING = ['30', '90', '180', '365'];

function BenefitFields({ draft, equipment, busy, onChange }: { draft: BenefitDraft; equipment: Equipment[]; busy: boolean; onChange: (next: Partial<BenefitDraft>) => void }) {
  const id = useId();
  const { data, roles } = useDashboardContext();
  const plans = ((data.collections.vipPlans ?? []) as Array<{ id: string; name: string }>).map((plan) => ({ value: plan.id, label: plan.name }));
  const { kind, ref, from, days, amount, recurring } = draft;
  const pick = (field: 'kind' | 'ref' | 'from', label: string, options: SelectOption[], note?: string) => <div className="bd-field"><label htmlFor={`${id}-${field}`}>{label}</label>
    <SelectField id={`${id}-${field}`} label={label} value={draft[field]} options={options} placeholder="Escolha" disabled={busy} onChange={(value) => onChange(field === 'kind' ? { kind: value, ref: '' } : { [field]: value })} />{note && <small>{note}</small>}</div>;
  const timed = kind === 'vip' || kind === 'role';
  return <>
    {pick('kind', 'O que o cliente recebe', KINDS)}
    {kind === 'upgrade' && pick('from', 'De qual plano', plans.filter(({ value }) => value !== ref), 'Só quem tem este plano ativo pode comprar.')}
    {(kind === 'vip' || kind === 'upgrade') && pick('ref', kind === 'vip' ? 'Plano' : 'Para qual plano', plans.filter(({ value }) => value !== from || kind === 'vip'),
      plans.length === 0 ? 'Crie antes um plano na página VIP.' : kind === 'upgrade' ? 'O vencimento que a pessoa já tem não muda.' : 'Quem já tem este plano ganha mais tempo.')}
    {kind === 'role' && pick('ref', 'Cargo', roles.map((role) => ({ value: role.id, label: role.name, role })), 'O bot recusa cargos com permissões de equipe.')}
    {kind === 'item' && pick('ref', 'Equipamento', equipment.map(({ key, name }) => ({ value: key, label: name })))}
    {kind === 'coins' && <div className="bd-field"><label htmlFor={`${id}-amount`}>Quantas moedas</label>
      <input id={`${id}-amount`} required inputMode="numeric" pattern="[0-9]*" maxLength={9} autoComplete="off" value={amount} disabled={busy} onChange={(event) => onChange({ amount: event.target.value })} /></div>}
    {timed && <div className="bd-field"><label htmlFor={`${id}-days`}>Duração em dias</label>
      <input id={`${id}-days`} inputMode="numeric" pattern="[0-9]*" maxLength={4} autoComplete="off" placeholder="Permanente" value={days} disabled={busy}
        onChange={(event) => onChange({ days: event.target.value, ...(RECURRING.includes(event.target.value) ? {} : { recurring: '0' }) })} />
      <small>{kind === 'vip' ? 'Vazio: permanente, só se o plano não tiver duração.' : 'Vazio: permanente.'}</small></div>}
    {timed && <label className="bd-toggle bd-field--wide"><span><strong>Aceitar assinatura</strong><small>O cliente pode autorizar a cobrança repetida na página do Mercado Pago. Só com ele, e para 30, 90, 180 ou 365 dias.</small></span>
      <input type="checkbox" checked={recurring === '1'} disabled={busy || !RECURRING.includes(days)} onChange={(event) => onChange({ recurring: event.target.checked ? '1' : '0' })} /></label>}
  </>;
}

/** `kind`: ligar na loja é do produto; com variações, preço, estoque e entrega são de cada uma. */
function StoreForm({ initial, equipment, kind, busy, status, onSubmit, onClear, onCancel }: { initial: Store; equipment: Equipment[]; kind: 'product' | 'parent' | 'variant'; busy: boolean; status: string; onSubmit: (draft: StoreDraft) => void; onClear: (count: number) => void; onCancel: () => void }) {
  const id = useId();
  const { roles } = useDashboardContext();
  const [draft, setDraft] = useState<StoreDraft>({ roleId: initial.roleId ?? '', inStore: initial.on ? '1' : '0', delivery: initial.delivery, stock: initial.stock == null ? '' : String(initial.stock), content: '' });
  const [benefit, setBenefit] = useState<BenefitDraft>(() => {
    const { kind: gift = 'vip', ref = '', from = '', days, amount, recurring } = initial.benefit ?? {};
    return { kind: gift, ref, from, days: days ? String(days) : '', amount: amount ? String(amount) : '', recurring: recurring ? '1' : '0' };
  });
  const keys = draft.delivery === 'keys';
  const gives = draft.delivery === 'benefit';
  const incomplete = gives && ((benefit.kind !== 'coins' && !benefit.ref) || (benefit.kind === 'upgrade' && !benefit.from));
  const submit = (event: FormEvent) => { event.preventDefault(); onSubmit(gives ? { ...draft, content: '', ...benefit } : draft); };
  return <form onSubmit={submit}>
    <div className="bd-editor-grid">
      {kind !== 'variant' && <label className="bd-toggle bd-field--wide"><span><strong>Vender na loja automática</strong><small>O produto aparece na mensagem da loja, no Discord.{kind === 'parent' && ' O estoque e a entrega ficam em cada variação.'}</small></span>
        <input type="checkbox" checked={draft.inStore === '1'} disabled={busy} onChange={(event) => setDraft({ ...draft, inStore: event.target.checked ? '1' : '0' })} /></label>}
      {kind !== 'parent' && <>
      <div className="bd-field"><label htmlFor={`${id}-delivery`}>Entrega depois do pagamento</label>
        <SelectField id={`${id}-delivery`} label="Entrega depois do pagamento" value={draft.delivery} options={initial.benefit === undefined ? DELIVERIES : [...DELIVERIES, BENEFIT]} disabled={busy} onChange={(delivery) => setDraft({ ...draft, delivery })} /></div>
      {keys ? <div className="bd-field"><span>Estoque</span><small>{initial.keys} {initial.keys === 1 ? 'chave guardada' : 'chaves guardadas'}. Cada venda gasta uma por unidade.</small>
        {initial.keys > 0 && <button type="button" className="bd-link" disabled={busy} onClick={() => onClear(initial.keys)}>Apagar as chaves guardadas</button>}</div>
        : <div className="bd-field"><label htmlFor={`${id}-stock`}>Estoque</label>
          <input id={`${id}-stock`} inputMode="numeric" pattern="[0-9]*" maxLength={6} autoComplete="off" placeholder="Sem limite" value={draft.stock} disabled={busy} onChange={(event) => setDraft({ ...draft, stock: event.target.value })} />
          <small>Vazio: sem limite.</small></div>}
      {gives && <BenefitFields draft={benefit} equipment={equipment} busy={busy} onChange={(next) => setBenefit({ ...benefit, ...next })} />}
      {(keys || draft.delivery === 'text') && <div className="bd-field bd-field--wide"><label htmlFor={`${id}-content`}>{keys ? 'Adicionar chaves, uma por linha' : 'O que o cliente recebe'}</label>
        <textarea id={`${id}-content`} maxLength={keys ? 4000 : 1500} autoComplete="off" spellCheck={false} value={draft.content} disabled={busy}
          placeholder={keys ? 'usuario:senha' : initial.hasContent ? 'Já há um conteúdo guardado. Escreva só para trocar.' : 'Um link, um texto ou instruções'} onChange={(event) => setDraft({ ...draft, content: event.target.value })} />
        <small>Fica criptografado e não aparece de novo aqui.{keys && ' As chaves repetidas ficam de fora.'}</small></div>}
      {initial.roleId !== undefined && <div className="bd-field bd-field--wide"><label htmlFor={`${id}-role`}>Cargo que o cliente ganha{draft.delivery !== 'role' && ' (opcional)'}</label>
        <SelectField id={`${id}-role`} label="Cargo que o cliente ganha" value={draft.roleId} placeholder="Nenhum" disabled={busy} onChange={(roleId) => setDraft({ ...draft, roleId })}
          options={[{ value: '', label: 'Nenhum' }, ...roles.map((role) => ({ value: role.id, label: role.name, role }))]} />
        <small>Precisa estar abaixo do cargo do bot e do seu. Sai sozinho se o pedido for devolvido inteiro.</small></div>}
      </>}
    </div>
    <footer><span role="status">{status}</span><button type="button" className="is-quiet" disabled={busy} onClick={onCancel}>Cancelar</button><button type="submit" disabled={busy || incomplete}>{busy ? 'Salvando…' : 'Salvar'}</button></footer>
  </form>;
}
