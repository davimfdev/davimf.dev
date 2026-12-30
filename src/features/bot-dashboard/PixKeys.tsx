import { useCallback, useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { Check, Copy, Link2, Pencil, Plus, Trash2, Unlink } from 'lucide-react';
import { describeError } from './api';
import { useDashboardContext, type DashboardContext } from './dashboardContext';
import { SelectField } from './SelectField';

type Key = { id: string; type: string; value: string; name: string };
type Person = { id: string; name: string; seller: boolean; keys: Key[]; mercadoPago?: string | null; service?: string | null; maxInstallments?: number; card?: number; cardFee?: string };
type Answer = { owner: boolean; people: Person[] };
type Draft = { type: string; value: string; name: string };

// Os tipos de PixKeyNormalizer, no bot; é ele que confere o valor.
const TYPES = [
  { value: 'CPF', label: 'CPF' }, { value: 'CNPJ', label: 'CNPJ' }, { value: 'PHONE', label: 'Telefone' },
  { value: 'EMAIL', label: 'E-mail' }, { value: 'RANDOM', label: 'Chave aleatória' },
];
// O máximo de parcelas no cartão; 0 não aceita.
const CARD = ['Só Pix', 'Pix e cartão à vista', ...Array.from({ length: 11 }, (_, i) => `Pix e cartão em até ${i + 2}x`)].map((label, i) => ({ value: String(i), label }));
type Service = { id: string; label: string; summary: string; help: ReactNode; fields: { label: string; placeholder: string }[] };
// Os de GatewayAccounts.ALL, no bot; é ele que confere a chave.
const SERVICES: Service[] = [
  { id: 'mercadopago', label: 'Mercado Pago', summary: 'Pix e cartão em até 12x', fields: [{ label: 'Access Token de produção', placeholder: 'APP_USR-…' }],
    help: <>Fica em <a href="https://www.mercadopago.com.br/developers/panel/app" target="_blank" rel="noreferrer">Suas integrações</a>, na sua aplicação, em Credenciais de produção.</> },
  { id: 'asaas', label: 'Asaas', summary: 'Pix e cartão à vista', fields: [{ label: 'Chave de API', placeholder: '$aact_prod_…' }],
    help: 'No site do Asaas, abra Integrações, Chaves de API, e crie uma só para o bot.' },
  { id: 'pushinpay', label: 'PushinPay', summary: 'Pix, sem pedir dados do cliente', fields: [{ label: 'Token da API', placeholder: '00000|…' }],
    help: 'Fica no painel da PushinPay, na parte de API ou integrações.' },
  { id: 'misticpay', label: 'MisticPay', summary: 'Pix', fields: [{ label: 'Client ID', placeholder: 'pk_…' }, { label: 'Client Secret', placeholder: 'sk_…' }],
    help: 'No painel, abra API, Chaves de Acesso. Marque só criar e consultar transações.' },
];
const serviceOf = (person: Person) => SERVICES.find(({ id }) => id === (person.service ?? 'mercadopago')) ?? SERVICES[0];
const typeLabel = (type: string) => TYPES.find(({ value }) => value === type)?.label ?? type;

export function PixSection() {
  return <PixKeys runAction={useDashboardContext().runAction} />;
}

/** As chaves do /pix. O bot decide o que cada um vê: o vendedor, as suas; o dono do servidor, as de todos. */
export function PixKeys({ runAction }: Pick<DashboardContext, 'runAction'>) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(true);
  /** O formulário aberto: `id da pessoa/id da chave`, `id da pessoa/` para uma chave nova ou `id da pessoa/mp` para o serviço de pagamento. */
  const [open, setOpen] = useState<string | null>(null);

  const run = useCallback(async (kind: string, payload: Record<string, string>, done = '') => {
    setBusy(true); setError(''); setMessage('');
    try { setAnswer(JSON.parse(await runAction(kind, payload)) as Answer); setOpen(null); setMessage(done); }
    catch (reason) { setError(describeError(reason)); }
    finally { setBusy(false); }
  }, [runAction]);
  useEffect(() => { void run('pix', {}); }, [run]);

  // Com um formulário aberto o erro aparece dentro dele: o topo pode estar fora da tela.
  const status = !open && <p role="status">{error || message || (busy ? 'Consultando o bot…' : '')}</p>;
  if (!answer) return <>{status}{error && <button type="button" className="bd-button bd-button--quiet" onClick={() => void run('pix', {})}>Tentar de novo</button>}</>;

  return <>
    {status}
    {answer.people.length === 0 && <p className="bd-guidance">Ninguém tem o cargo de vendedor ainda. Quando alguém receber o cargo, aparece aqui.</p>}
    {answer.people.map((person) => <section key={person.id} className="bd-editor bd-collection" aria-label={`Chaves de ${person.name}`} aria-busy={busy}>
      <header><div><h2>{answer.owner ? person.name : 'Suas chaves'}</h2>
        <small>{!person.seller ? 'Não tem mais o cargo de vendedor.' : person.mercadoPago ? `Todas as cobranças saem por ${serviceOf(person).label}.` : 'A primeira da lista é a usada nos orçamentos.'}</small></div>{!person.mercadoPago && <span>{person.keys.length}</span>}</header>
      <div className="bd-collection-list">
        {!person.mercadoPago && person.keys.length === 0 && open !== `${person.id}/` && <p className="bd-collection-empty">Nenhuma chave cadastrada.</p>}
        {!person.mercadoPago && person.keys.map((key) => {
          const form = `${person.id}/${key.id}`;
          return <article key={key.id} className="bd-collection-item" aria-label={key.value}>
            <div className="bd-item-row">
              <div className="bd-item-heading"><strong>{key.value}</strong><small>{typeLabel(key.type)} · {key.name}</small></div>
              <div className="bd-item-actions">
                <button type="button" className="is-quiet" aria-expanded={open === form} disabled={busy} onClick={() => { setError(''); setOpen(open === form ? null : form); }}><Pencil /> Editar</button>
                <button type="button" className="is-danger" aria-label={`Excluir ${key.value}`} disabled={busy} onClick={() => {
                  if (window.confirm(`Excluir a chave ${key.value}? Isso não pode ser desfeito.`)) void run('pix-delete', { id: key.id }, 'Chave excluída.');
                }}><Trash2 /></button>
              </div>
            </div>
            {open === form && <KeyForm initial={key} busy={busy} error={error} onCancel={() => { setError(''); setOpen(null); }}
              onSubmit={({ value, name }) => void run('pix-save', { id: key.id, value, name }, 'Chave atualizada.')} />}
          </article>;
        })}
        {open === `${person.id}/` && <article className="bd-collection-item" aria-label="Nova chave"><KeyForm busy={busy} error={error} onCancel={() => { setError(''); setOpen(null); }}
          onSubmit={(draft) => void run('pix-save', { userId: person.id, ...draft }, 'Chave cadastrada.')} /></article>}
        {(person.seller || person.mercadoPago) && <article className="bd-collection-item" aria-label="Confirmação automática">
          <div className="bd-item-row">
            <div className="bd-item-heading"><strong>{person.mercadoPago ? serviceOf(person).label : 'Confirmação automática'}</strong>
              <small>{person.mercadoPago ? `${person.mercadoPago === 'Conta conectada' ? 'Conectado' : `Conectado em ${person.mercadoPago}`}. O pagamento é confirmado sozinho.${person.keys.length ? ' Suas chaves Pix estão guardadas e voltam se você desconectar.' : ''}` : 'Conecte um serviço de pagamento e a venda é confirmada sozinha. Ele passa a valer no lugar das chaves Pix.'}</small></div>
            <div className="bd-item-actions">
              {person.seller && <button type="button" className="is-quiet" aria-expanded={open === `${person.id}/mp`} disabled={busy}
                onClick={() => { setError(''); setOpen(open === `${person.id}/mp` ? null : `${person.id}/mp`); }}><Link2 /> {person.mercadoPago ? 'Trocar chave' : 'Conectar'}</button>}
              {person.mercadoPago && <button type="button" className="is-danger" aria-label={`Desconectar ${serviceOf(person).label}`} disabled={busy} onClick={() => {
                if (window.confirm(`Desconectar ${serviceOf(person).label}? As próximas cobranças voltam a usar as chaves Pix.`)) void run('mp-delete', { userId: person.id }, 'Conta desconectada.');
              }}><Unlink /></button>}
            </div>
          </div>
          {person.mercadoPago && person.card !== undefined && person.maxInstallments !== 0 && <div className="bd-field"><span>O que o cliente pode usar</span>
            <SelectField id={`${person.id}-card`} label="O que o cliente pode usar" value={String(person.card)} options={CARD.slice(0, (person.maxInstallments ?? 12) + 1)} disabled={busy}
              onChange={(max) => void run('mp-card', { userId: person.id, max }, 'Formas de pagamento atualizadas.')} />
            <small>No cartão, a taxa costuma ser maior e o cliente pode contestar a compra depois da entrega.</small></div>}
          {person.mercadoPago && !!person.card && person.cardFee !== undefined && <FeeForm key={person.cardFee} initial={person.cardFee} busy={busy}
            onSubmit={(fee) => void run('mp-fee', { userId: person.id, fee }, Number(fee.replace(',', '.')) ? 'Taxa do cartão repassada ao cliente.' : 'Você paga a taxa do cartão.')} />}
          {open === `${person.id}/mp` && <ServiceForm busy={busy} error={error} onCancel={() => { setError(''); setOpen(null); }}
            // Sem `service` na resposta, o bot é de antes de existir outro serviço.
            services={person.mercadoPago || person.service === undefined ? [serviceOf(person)] : SERVICES}
            onSubmit={(service, token) => void run('mp-save', { userId: person.id, service: service.id, token }, `${service.label} conectado.`)} />}
          {person.mercadoPago && serviceOf(person).id === 'mercadopago' && <Webhook />}
        </article>}
      </div>
      {person.seller && !person.mercadoPago && open !== `${person.id}/` && <div className="bd-card-actions">
        <button type="button" className="bd-button bd-button--quiet" disabled={busy} onClick={() => { setError(''); setOpen(`${person.id}/`); }}><Plus /> Adicionar chave</button></div>}
    </section>)}
  </>;
}

/** A mesma conta de GatewayAccounts.Card.total, no bot, para uma cobrança de R$ 100. */
const cardPrice = (fee: number) => (Math.ceil(1e8 / (1e4 - Math.round(fee * 100))) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function FeeForm({ initial, busy, onSubmit }: { initial: string; busy: boolean; onSubmit: (fee: string) => void }) {
  const id = useId();
  const [fee, setFee] = useState(initial === '0' ? '' : initial);
  const value = fee.trim() || '0';
  const rate = /^\d{1,2}([.,]\d{1,2})?$/.test(value) ? Number(value.replace(',', '.')) : NaN;
  return <form className="bd-field" onSubmit={(event) => { event.preventDefault(); onSubmit(value); }}>
    <label htmlFor={id}>Taxa do cartão repassada ao cliente (%)</label>
    <div className="bd-field-action">
      <input id={id} inputMode="decimal" autoComplete="off" maxLength={5} placeholder="0" aria-describedby={`${id}-help`} value={fee} disabled={busy} onChange={(event) => setFee(event.target.value)} />
      <button type="submit" className="bd-button bd-button--quiet" disabled={busy || value === initial || !(rate <= 30)}>Salvar</button></div>
    <small id={`${id}-help`}>{!(rate <= 30) ? 'Use um número até 30, como 4,98.' : rate ? `Uma cobrança de R$ 100,00 sai por ${cardPrice(rate)} no cartão. O cliente vê o preço antes de escolher; no Pix nada muda.`
      : 'Deixe vazio para você pagar a taxa. A sua aparece na conta do serviço, na parte de taxas ou custos.'}</small>
  </form>;
}

function Webhook() {
  const [copied, setCopied] = useState<boolean | null>(null);
  const url = `${window.location.origin}/api/payments/webhooks/sellers`;
  return <div className="bd-item-row bd-item-row--next">
    <div className="bd-item-heading"><strong>Avisos de pagamento</strong>
      <small>Opcional, melhora a nota da sua integração. Em <a href="https://www.mercadopago.com.br/developers/panel/app" target="_blank" rel="noreferrer">Suas integrações</a>, abra Webhooks, marque o evento Order e cole o endereço{copied === false ? <>: <code>{url}</code></> : '.'}</small></div>
    <div className="bd-item-actions"><button type="button" className="is-quiet" onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true), () => setCopied(false))}>
      {copied ? <Check /> : <Copy />} <span role="status">{copied ? 'Copiado' : 'Copiar endereço'}</span></button></div>
  </div>;
}

function ServiceForm({ services, busy, error, onSubmit, onCancel }: { services: Service[]; busy: boolean; error: string; onSubmit: (service: Service, token: string) => void; onCancel: () => void }) {
  const id = useId();
  const [service, setService] = useState(services[0]);
  const [values, setValues] = useState(['', '']);
  // Com dois campos, o bot espera "campo1:campo2".
  return <form onSubmit={(event) => { event.preventDefault(); onSubmit(service, service.fields.map((_, i) => values[i].trim()).join(':')); }}>
    <div className="bd-editor-grid">
    {services.length > 1 && <div className="bd-field bd-field--wide"><span>Serviço</span>
      <SelectField id={`${id}-service`} label="Serviço" value={service.id} options={services.map(({ id: value, label, summary }) => ({ value, label: `${label} · ${summary}` }))} disabled={busy}
        onChange={(value) => { setService(services.find((item) => item.id === value) ?? services[0]); setValues(['', '']); }} /></div>}
    {service.fields.map(({ label, placeholder }, i) => <div key={label} className={service.fields.length > 1 ? 'bd-field' : 'bd-field bd-field--wide'}><label htmlFor={`${id}-${i}`}>{label}</label>
      <input id={`${id}-${i}`} type="password" required maxLength={400 / service.fields.length} autoComplete="off" placeholder={placeholder} aria-describedby={`${id}-help`} value={values[i]} disabled={busy}
        onChange={(event) => setValues(values.map((value, at) => at === i ? event.target.value : value))} /></div>)}
    </div>
    <div className="bd-field"><small id={`${id}-help`}>{service.help} Ela dá acesso à sua conta: é guardada criptografada e não aparece de novo.</small></div>
    <footer><span role="status">{error}</span><button type="button" className="is-quiet" disabled={busy} onClick={onCancel}>Cancelar</button><button type="submit" disabled={busy}>{busy ? 'Conferindo…' : 'Conectar'}</button></footer>
  </form>;
}

function KeyForm({ initial, busy, error, onSubmit, onCancel }: { initial?: Key; busy: boolean; error: string; onSubmit: (draft: Draft) => void; onCancel: () => void }) {
  const id = useId();
  const [draft, setDraft] = useState<Draft>({ type: initial?.type ?? 'CPF', value: initial?.value ?? '', name: initial?.name ?? '' });
  const submit = (event: FormEvent) => { event.preventDefault(); onSubmit(draft); };
  return <form onSubmit={submit}>
    <div className="bd-editor-grid">
      {!initial && <div className="bd-field"><span>Tipo</span>
        <SelectField id={`${id}-type`} label="Tipo" value={draft.type} options={TYPES} disabled={busy} onChange={(type) => setDraft({ ...draft, type })} /></div>}
      <div className="bd-field"><label htmlFor={`${id}-value`}>{typeLabel(draft.type)}</label>
        <input id={`${id}-value`} required maxLength={80} autoComplete="off" value={draft.value} disabled={busy} onChange={(event) => setDraft({ ...draft, value: event.target.value })} /></div>
      <div className="bd-field"><label htmlFor={`${id}-name`}>Nome de quem recebe</label>
        <input id={`${id}-name`} required maxLength={25} autoComplete="off" value={draft.name} disabled={busy} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></div>
    </div>
    <footer><span role="status">{error}</span><button type="button" className="is-quiet" disabled={busy} onClick={onCancel}>Cancelar</button><button type="submit" disabled={busy}>{busy ? 'Salvando…' : 'Salvar'}</button></footer>
  </form>;
}
