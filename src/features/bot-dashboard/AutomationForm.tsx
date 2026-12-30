import { useId, useRef, useState, type FormEvent } from 'react';
import { ArrowUp, FlaskConical, Plus, X } from 'lucide-react';
import { describeError } from './api';
import { useDashboardContext } from './dashboardContext';
import { FieldControl } from './FieldControl';
import type { FieldKind } from './sections/fields';
import { SelectField, type SelectOption } from './SelectField';

type Values = Record<string, string>;
export type Definition = {
  trigger: string;
  schedule: { at: string; repeat: string } | null;
  cooldownSeconds: number;
  conditions: { field: string; op: string; values: string[] }[];
  actions: { type: string; params: Values }[];
};
/** `off`: por que não dá para usar agora. O bot recusa do mesmo jeito; aqui é só o aviso. */
type Item = { key: string; label: string; off: string | null };
type Param = Item & { kind: FieldKind; required: boolean; max: number; options: SelectOption[] };
/** Tudo que o editor oferece vem do bot, então um gatilho ou uma ação nova aparece aqui sem mudar o site. */
export type AutomationCatalog = {
  triggers: (Item & { person: boolean; fields: string[]; placeholders: string[] })[];
  fields: (Item & { type: 'list' | 'number' | 'money' | 'text'; kind: FieldKind; options: SelectOption[] })[];
  actions: (Item & { person: boolean; params: Param[] })[];
};
export type StepResult = { label: string; ok: boolean | null; detail: string | null };
type Simulation = { matched: boolean; conditions: boolean[]; steps: StepResult[] };

const NUMBER_OPS = [{ value: 'gte', label: 'a partir de' }, { value: 'lte', label: 'até' }, { value: 'eq', label: 'igual a' }];
const OPS = {
  list: [{ value: 'any', label: 'é um destes' }, { value: 'none', label: 'não é nenhum destes' }],
  number: NUMBER_OPS, money: NUMBER_OPS,
  text: [{ value: 'contains', label: 'contém' }, { value: 'not_contains', label: 'não contém' }],
};
const REPEAT = [{ value: 'none', label: 'Não repete' }, { value: 'daily', label: 'Todo dia' }, { value: 'weekly', label: 'Toda semana' }, { value: 'monthly', label: 'Todo mês' }];

const optionsOf = (items: Item[]) => items.map(({ key, label, off }) => ({ value: key, label: off ? `${label} · ${off}` : label }));
/** O bot recebe sempre uma lista de textos; cada controle devolve do seu jeito. */
const asValues = (kind: FieldKind, value: unknown) => (Array.isArray(value) ? value.map(String)
  : kind === 'voices' ? String(value).split(',').filter(Boolean) : [String(value)]);

export function StepList({ steps }: { steps: StepResult[] }) {
  return <ol className="bd-step-list">{steps.map((step, index) => <li key={index}>
    <strong>{step.ok === null ? 'Em andamento' : step.ok ? 'Certo' : 'Falhou'}</strong> · {step.label}{step.detail && `: ${step.detail}`}
  </li>)}</ol>;
}

export function AutomationForm({ initial, catalog, busy, status, onSubmit, onCancel }: {
  initial?: { name: string; definition: Definition }; catalog: AutomationCatalog; busy: boolean; status: string;
  onSubmit: (name: string, definition: Definition) => void; onCancel: () => void;
}) {
  const id = useId();
  const nextKey = useRef(0);
  const keyed = <T,>(item: T) => ({ ...item, uid: nextKey.current++ });
  const [name, setName] = useState(initial?.name ?? '');
  const [trigger, setTrigger] = useState(initial?.definition.trigger ?? '');
  const [schedule, setSchedule] = useState(initial?.definition.schedule ?? { at: '', repeat: 'none' });
  const [cooldown, setCooldown] = useState<unknown>(initial?.definition.cooldownSeconds || '');
  const [conditions, setConditions] = useState(() => (initial?.definition.conditions ?? []).map(keyed));
  const [actions, setActions] = useState(() => (initial?.definition.actions ?? [{ type: '', params: {} as Values }]).map(keyed));

  const chosen = catalog.triggers.find(({ key }) => key === trigger);
  const fields = catalog.fields.filter(({ key }) => chosen?.fields.includes(key));
  const definition = (): Definition => ({
    trigger, schedule: trigger === 'schedule' ? schedule : null, cooldownSeconds: Math.round(Number(cooldown) || 0),
    conditions: conditions.map(({ field, op, values }) => ({ field, op, values })), actions: actions.map(({ type, params }) => ({ type, params })),
  });
  const pickTrigger = (key: string) => {
    const allowed = catalog.triggers.find((item) => item.key === key)?.fields ?? [];
    setTrigger(key); setConditions(conditions.filter(({ field }) => allowed.includes(field)));
  };
  const patchCondition = (uid: number, patch: Partial<Definition['conditions'][number]>) => setConditions((all) => all.map((item) => (item.uid === uid ? { ...item, ...patch } : item)));
  const patchAction = (uid: number, patch: Partial<Definition['actions'][number]>) => setActions((all) => all.map((item) => (item.uid === uid ? { ...item, ...patch } : item)));
  const moveUp = (index: number) => setActions((all) => all.map((item, i) => (i === index - 1 ? all[index] : i === index ? all[index - 1] : item)));
  const submit = (event: FormEvent) => { event.preventDefault(); onSubmit(name.trim(), definition()); };

  return <form onSubmit={submit}>
    <div className="bd-editor-grid">
      <FieldControl id={`${id}-name`} disabled={busy} value={name} onChange={(value) => setName(String(value))}
        field={{ key: 'name', label: 'Nome', kind: 'text', required: true, maxLength: 80, placeholder: 'Ex: Boas-vindas do VIP' }} />
      <div className="bd-field" role="group" aria-label="Quando"><span>Quando</span>
        <SelectField id={`${id}-trigger`} label="Quando" value={trigger} options={optionsOf(catalog.triggers)} placeholder="Escolha o que começa a automação" disabled={busy} onChange={pickTrigger} /></div>
      {trigger === 'schedule' && <>
        <FieldControl id={`${id}-at`} disabled={busy} value={schedule.at} onChange={(at) => setSchedule({ ...schedule, at: String(at) })}
          field={{ key: 'at', label: 'Data e horário', kind: 'datetime', required: true, description: 'No horário de Brasília.' }} />
        <FieldControl id={`${id}-repeat`} disabled={busy} value={schedule.repeat} onChange={(repeat) => setSchedule({ ...schedule, repeat: String(repeat) })}
          field={{ key: 'repeat', label: 'Repetição', kind: 'select', options: REPEAT }} />
      </>}
      {chosen && trigger !== 'schedule' && <FieldControl id={`${id}-cooldown`} disabled={busy} value={cooldown} onChange={setCooldown}
        field={{ key: 'cooldown', label: 'Intervalo por pessoa (opcional)', kind: 'duration', description: 'Depois de rodar, espera este tempo para rodar de novo com a mesma pessoa. Até 30 dias.' }} />}
    </div>

    {fields.length > 0 && <fieldset className="bd-steps"><legend>Condições</legend>
      <small>{conditions.length ? 'Todas precisam ser verdade.' : 'Sem condições, a automação vale para todos os casos.'}</small>
      {conditions.map((condition, index) => {
        const field = catalog.fields.find(({ key }) => key === condition.field);
        const label = `Condição ${index + 1}`;
        return <div key={condition.uid} className="bd-collection-item" role="group" aria-label={label}>
          <div className="bd-rule">
            <SelectField id={`${id}-c${condition.uid}`} label={`${label}: o quê`} value={condition.field} options={optionsOf(fields)} disabled={busy}
              onChange={(key) => patchCondition(condition.uid, { field: key, op: OPS[catalog.fields.find((item) => item.key === key)?.type ?? 'list'][0].value, values: [] })} />
            {field && <SelectField id={`${id}-o${condition.uid}`} label={`${label}: comparação`} value={condition.op} options={OPS[field.type]} disabled={busy} onChange={(op) => patchCondition(condition.uid, { op })} />}
            <button type="button" className="bd-icon-button" aria-label={`Remover condição ${index + 1}`} disabled={busy} onClick={() => setConditions(conditions.filter(({ uid }) => uid !== condition.uid))}><X /></button>
          </div>
          {field && <FieldControl id={`${id}-v${condition.uid}`} disabled={busy} value={field.type === 'list' ? condition.values : condition.values[0]}
            onChange={(value) => patchCondition(condition.uid, { values: asValues(field.kind, value) })} field={{ ...field, required: true, maxLength: 200 }} />}
        </div>;
      })}
      <button type="button" className="bd-button bd-button--quiet" disabled={busy || conditions.length >= 10}
        onClick={() => setConditions([...conditions, keyed({ field: fields[0].key, op: OPS[fields[0].type][0].value, values: [] as string[] })])}><Plus /> Adicionar condição</button>
    </fieldset>}

    <fieldset className="bd-steps"><legend>Ações</legend>
      <small>Feitas em ordem. Se uma falhar, as seguintes continuam.</small>
      {actions.map((action, index) => {
        const type = catalog.actions.find(({ key }) => key === action.type);
        const label = `Ação ${index + 1}`;
        return <div key={action.uid} className="bd-collection-item" role="group" aria-label={label}>
          <div className="bd-rule"><span>{index + 1}.</span>
            <SelectField id={`${id}-a${action.uid}`} label={`${label}: o que fazer`} value={action.type} placeholder="Escolha o que fazer" disabled={busy}
              options={optionsOf(catalog.actions.filter((item) => !item.person || !chosen || chosen.person || item.key === action.type))} onChange={(key) => patchAction(action.uid, { type: key, params: {} })} />
            {index > 0 && <button type="button" className="bd-icon-button" aria-label={`Subir ação ${index + 1}`} disabled={busy} onClick={() => moveUp(index)}><ArrowUp /></button>}
            {actions.length > 1 && <button type="button" className="bd-icon-button" aria-label={`Remover ação ${index + 1}`} disabled={busy} onClick={() => setActions(actions.filter(({ uid }) => uid !== action.uid))}><X /></button>}
          </div>
          {type?.params.map((param) => <FieldControl key={`${action.type}-${param.key}`} id={`${id}-${action.uid}-${param.key}`} disabled={busy} value={action.params[param.key]}
            // Durações saem de uma conta com horas e dias e podem vir quebradas; o bot só aceita inteiro.
            onChange={(value) => patchAction(action.uid, { params: { ...action.params, [param.key]: param.kind === 'duration' && value !== '' ? String(Math.round(Number(value))) : String(value) } })}
            field={{ ...param, min: param.kind === 'number' ? 1 : undefined, max: param.kind === 'number' ? param.max : undefined, maxLength: param.kind === 'textarea' ? param.max : undefined,
              description: param.kind === 'textarea' && chosen ? `Troca sozinho: ${chosen.placeholders.map((key) => `{${key}}`).join(' ')}` : undefined }} />)}
        </div>;
      })}
      <button type="button" className="bd-button bd-button--quiet" disabled={busy || actions.length >= 10} onClick={() => setActions([...actions, keyed({ type: '', params: {} as Values })])}><Plus /> Adicionar ação</button>
    </fieldset>

    {chosen && <Simulator key={trigger} id={id} fields={fields} definition={definition} busy={busy} />}
    <footer><span role="status">{status}</span><button type="button" className="is-quiet" disabled={busy} onClick={onCancel}>Cancelar</button><button type="submit" disabled={busy}>{busy ? 'Salvando…' : 'Salvar'}</button></footer>
  </form>;
}

/** Roda a automação de mentira no bot, com os dados daqui. Nada é enviado nem dado a ninguém. */
function Simulator({ id, fields, definition, busy }: { id: string; fields: AutomationCatalog['fields']; definition: () => Definition; busy: boolean }) {
  const { runAction } = useDashboardContext();
  const [sample, setSample] = useState<Record<string, string[]>>({});
  const [result, setResult] = useState<Simulation | null>(null);
  const [status, setStatus] = useState('');
  const [running, setRunning] = useState(false);
  const simulate = async () => {
    setRunning(true); setResult(null); setStatus('Simulando no bot…');
    try {
      const answer = JSON.parse(await runAction('automation-simulate', { definition: JSON.stringify(definition()), sample: JSON.stringify(sample) })) as Simulation;
      setResult(answer); setStatus(answer.matched ? 'Neste caso a automação rodaria.' : 'Neste caso a automação não rodaria.');
    } catch (reason) { setStatus(describeError(reason)); }
    finally { setRunning(false); }
  };
  return <fieldset className="bd-steps"><legend>Simular</legend>
    <small>Nada é enviado nem dado a ninguém. A pessoa do teste é você, e o que ficar vazio conta como desconhecido.</small>
    {fields.length > 0 && <div className="bd-editor-grid">{fields.map((field) => <FieldControl key={field.key} id={`${id}-s-${field.key}`} disabled={running} value={field.type === 'list' ? sample[field.key] ?? [] : sample[field.key]?.[0]}
      onChange={(value) => setSample({ ...sample, [field.key]: asValues(field.kind, value) })}
      field={{ ...field, maxLength: 200, description: field.key === 'roles' || field.key === 'level' ? 'Vazio usa o seu.' : undefined }} />)}</div>}
    <button type="button" className="bd-button bd-button--quiet" disabled={busy || running} onClick={() => void simulate()}><FlaskConical /> Simular</button>
    <div role="status">{status}
      {result && !result.matched && result.conditions.includes(false) && <p>Não atendidas: {result.conditions.flatMap((ok, index) => (ok ? [] : [`condição ${index + 1}`])).join(', ')}.</p>}
      {result && <StepList steps={result.steps} />}
    </div>
  </fieldset>;
}
