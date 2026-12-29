import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { describeError } from '../api';
import { BotOffline } from '../BotOffline';
import { BotScreen } from '../BotScreen';
import { CommandList } from '../CommandForm';
import { useDashboardContext } from '../dashboardContext';
import { RoleChip } from '../RoleChip';
import { SelectField } from '../SelectField';
import { useBotCommands, useBotScreen, type BotCommand } from '../useBotScreen';

type Person = { id: string; name?: string; username?: string; avatar?: string; bot?: boolean; left: boolean };
type Row = Person & { xp: number; level: number; money: number; callMs: number; inCall: boolean };
type Page = { rows: Row[]; total: number; pageSize: number; xpOn: boolean; moneyOn: boolean; currency: string };
type Profile = Person & {
  xpOn: boolean; moneyOn: boolean; currency: string; xp: number; level: number; levelInto: number; levelNeeded: number; xpRank: number;
  cash: number; bank: number; moneyRank: number; callMs: number; callTotalMs: number; callRank: number; inCall: boolean; callPaused?: string | null;
  mutedText: boolean; mutedVoice: boolean; joinedAt?: number; timeoutUntil?: number | null; roles?: string[]; editableRoles?: string[]; voiceChannel?: string;
  vip?: { plan: string; expiresAt: number | null }; warns?: number;
  cases?: Array<{ number: number; type: string; reason: string | null; at: number; active: boolean }>;
};

const SORTS = [{ key: 'call', label: 'Tempo em call' }, { key: 'xp', label: 'XP' }, { key: 'money', label: 'Economia' }];
const MEMBER_OPTION = 6;
const number = (value: number) => value.toLocaleString('pt-BR');
const date = (value: number) => new Date(value).toLocaleString('pt-BR', { dateStyle: 'medium', timeStyle: 'short' });
const place = (rank: number) => (rank > 0 ? `${number(rank)}º do servidor` : 'Fora do ranking');

function duration(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  return minutes >= 60 ? `${number(Math.floor(minutes / 60))}h ${minutes % 60}min` : `${minutes}min`;
}

/** Consulta o bot e guarda a resposta; `refresh` atualiza sem tirar o que já está na tela. */
function useBotData<T>(kind: string, payload: Record<string, string>) {
  const { runAction } = useDashboardContext();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const key = JSON.stringify(payload);
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((value) => value + 1), []);
  useEffect(() => {
    let current = true;
    setLoading(true); setError('');
    runAction(kind, JSON.parse(key) as Record<string, string>).then((result) => { if (current) setData(JSON.parse(result) as T); })
      .catch((reason) => { if (current) setError(describeError(reason)); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [runAction, kind, key, version]);
  return { data, error, loading, refresh };
}

function Avatar({ person }: { person: Person }) {
  return person.avatar ? <img className="bd-member-avatar" src={person.avatar} alt="" loading="lazy" /> : <span className="bd-member-avatar" aria-hidden>?</span>;
}

const displayName = ({ name, left, id }: Person) => name ?? (left ? `Saiu do servidor (final ${id.slice(-4)})` : 'Membro');

function Ranking({ onOpen }: { onOpen: (id: string) => void }) {
  const [sort, setSort] = useState('call');
  const [typed, setTyped] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const { data, error, loading, refresh } = useBotData<Page>('members', { sort, query, page: String(page) });
  useEffect(() => { const timer = setTimeout(() => { setQuery(typed.trim()); setPage(0); }, 500); return () => clearTimeout(timer); }, [typed]);
  const sorts = SORTS.filter(({ key }) => (key === 'xp' ? data?.xpOn !== false : key === 'money' ? data?.moneyOn !== false : true));
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return <section className="bd-editor" aria-busy={loading}>
    <header><div><h2>Membros</h2><small>{!query && data ? `${number(data.total)} pessoas. ` : ''}Escolha alguém para ver a ficha e agir. O tempo em call é o desta semana.</small></div>
      <button type="button" className="bd-button bd-button--quiet" disabled={loading} onClick={refresh}><RefreshCw /> Atualizar</button></header>
    <div className="bd-editor-body">
      <div className="bd-field"><input type="search" aria-label="Buscar membro" placeholder="Buscar por nome ou ID" value={typed} onChange={(event) => setTyped(event.target.value)} /></div>
      {!query && <div className="bd-bot-row" role="group" aria-label="Ordenar por">
        {sorts.map(({ key, label }) => <button key={key} type="button" className="bd-button bd-button--quiet" aria-pressed={sort === key} onClick={() => { setSort(key); setPage(0); }}>{label}</button>)}
      </div>}
      <p role="status">{error || (loading ? 'Consultando o bot…' : '')}{error && <> <button type="button" className="bd-link" onClick={refresh}>Tentar de novo</button></>}</p>
      {data && !data.rows.length && !loading && !error && <p>Ninguém com esse nome no servidor.</p>}
      {data && data.rows.length > 0 && <div className="bd-table-scroll"><table className="bd-table">
        <thead><tr>{!query && <th scope="col">#</th>}<th scope="col">Membro</th>{data.xpOn && <th scope="col">Nível</th>}{data.moneyOn && <th scope="col">{data.currency}</th>}<th scope="col">Em call</th></tr></thead>
        <tbody>{data.rows.map((row, index) => <tr key={row.id}>
          {!query && <td>{page * data.pageSize + index + 1}</td>}
          <td><button type="button" className="bd-member" onClick={() => onOpen(row.id)}><Avatar person={row} /><span><strong>{displayName(row)}</strong>{row.username && <small>{row.username}{row.bot && ' · bot'}</small>}</span></button></td>
          {data.xpOn && <td>{row.level}<small>{number(row.xp)} XP</small></td>}
          {data.moneyOn && <td>{number(row.money)}</td>}
          <td>{duration(row.callMs)}{row.inCall && <small>na call agora</small>}</td>
        </tr>)}</tbody>
      </table></div>}
      {pages > 1 && !query && <div className="bd-bot-row">
        <button type="button" className="bd-button bd-button--quiet" disabled={loading || page === 0} onClick={() => setPage(page - 1)}>Anterior</button>
        <span>Página {page + 1} de {pages}</span>
        <button type="button" className="bd-button bd-button--quiet" disabled={loading || page + 1 >= pages} onClick={() => setPage(page + 1)}>Próxima</button>
      </div>}
    </div>
  </section>;
}

/** Os cargos da pessoa. Editar usa /addcargo e /removecargo, com as mesmas regras e registros do Discord. */
function MemberRoles({ userId, held, editable, onChange }: { userId: string; held: string[]; editable: string[]; onChange: () => void }) {
  const { roles } = useDashboardContext();
  const screen = useBotScreen(onChange);
  const change = (name: 'addcargo' | 'removecargo', cargo: string) => {
    if (!screen.busy) void screen.send('command', { name, options: JSON.stringify({ usuario: userId, cargo }) });
  };
  const current = held.map((id) => roles.find((role) => role.id === id)).filter((role) => role !== undefined);
  const addable = roles.filter(({ id }) => editable.includes(id) && !held.includes(id));

  return <section className="bd-member-roles" aria-label="Cargos" aria-busy={screen.busy}>
    <h3>Cargos</h3>
    {current.length ? <div className="bd-chip-row">{current.map((role) => <RoleChip key={role.id} role={role}
      onRemove={editable.includes(role.id) ? () => change('removecargo', role.id) : undefined} />)}</div> : <p>Nenhum cargo.</p>}
    {addable.length > 0 && <SelectField id="member-add-role" label="Adicionar cargo" placeholder="Adicionar cargo" value="" disabled={screen.busy}
      options={addable.map((role) => ({ value: role.id, label: role.name, role }))} onChange={(id) => change('addcargo', id)} />}
    {!editable.length && <small>Para editar, você e o bot precisam poder gerenciar cargos no Discord.</small>}
    <BotScreen screen={screen} />
  </section>;
}

function MemberPage({ userId, onBack }: { userId: string; onBack: () => void }) {
  const { data: member, error, loading, refresh } = useBotData<Profile>('member', { userId });
  const { commands, error: commandsError, retry } = useBotCommands();
  // Todo comando que recebe um membro e não depende de canal vira uma ação da ficha.
  const actions = commands?.filter(({ quiet, options }) => quiet && options.some(({ type }) => type === MEMBER_OPTION));
  const preset = (command: BotCommand) => ({ [command.options.find(({ type }) => type === MEMBER_OPTION)!.name]: userId });
  const states = member ? [
    member.left && 'Fora do servidor', member.timeoutUntil && `De castigo até ${date(member.timeoutUntil)}`,
    member.mutedText && 'Mutado no chat', member.mutedVoice && 'Mutado na call', member.voiceChannel && `Em ${member.voiceChannel} agora`,
  ].filter(Boolean) : [];

  return <>
    <div className="bd-bot-row"><button type="button" className="bd-button bd-button--quiet" onClick={onBack}><ArrowLeft /> Todos os membros</button>
      <button type="button" className="bd-button bd-button--quiet" disabled={loading} onClick={refresh}><RefreshCw /> Atualizar</button>
      <span role="status">{error || (loading ? 'Consultando o bot…' : '')}</span></div>
    {member && <article className="bd-guild-card bd-member-card">
      <div className="bd-guild-card-head"><Avatar person={member} /><div><h2>{displayName(member)}</h2><small>{[member.username, ...states].filter(Boolean).join(' · ')}</small></div></div>
      <dl>
        {member.xpOn && <div><dt>Nível</dt><dd>{member.level}<small>{number(member.xp)} XP · faltam {number(Math.max(0, member.levelNeeded - member.levelInto))}</small><small>{place(member.xpRank)}</small></dd></div>}
        {member.moneyOn && <div><dt>{member.currency}</dt><dd>{number(member.cash + member.bank)}<small>{number(member.cash)} na mão · {number(member.bank)} no banco</small><small>{place(member.moneyRank)}</small></dd></div>}
        <div><dt>Em call nesta semana</dt><dd>{duration(member.callMs)}<small>{duration(member.callTotalMs)} no total</small><small>{member.inCall && member.callPaused ? `Pausado: ${member.callPaused}` : place(member.callRank)}</small></dd></div>
        <div><dt>VIP</dt><dd>{member.vip ? member.vip.plan : 'Não tem'}{member.vip && <small>{member.vip.expiresAt ? `Até ${date(member.vip.expiresAt)}` : 'Sem vencimento'}</small>}</dd></div>
        {member.warns !== undefined && <div><dt>Avisos ativos</dt><dd>{member.warns}</dd></div>}
        {member.joinedAt && <div><dt>Entrou em</dt><dd>{date(member.joinedAt)}</dd></div>}
      </dl>
      {member.roles && <MemberRoles userId={userId} held={member.roles} editable={member.editableRoles ?? []} onChange={refresh} />}
    </article>}
    <section className="bd-editor"><header><div><h2>Ações</h2><small>Os comandos do bot, já com este membro escolhido. Valem as suas permissões no Discord.</small></div></header>
      <div className="bd-editor-body">{commandsError ? <p role="alert">{commandsError} <button type="button" className="bd-link" onClick={() => void retry()}>Tentar de novo</button></p>
        : !actions ? <p role="status">Carregando as ações…</p>
        : actions.length ? <CommandList commands={actions} preset={preset} onAnswer={refresh} /> : <p>Você não tem permissão para agir em membros neste servidor.</p>}</div></section>
    {member?.cases && <section className="bd-editor"><header><div><h2>Histórico de moderação</h2><small>Os 20 casos mais recentes.</small></div></header>
      <div className="bd-editor-body">{member.cases.length ? <ul className="bd-case-list">{member.cases.map((item) => <li key={item.number}>
        <strong>#{item.number} · {item.type}{!item.active && ' (encerrado)'}</strong><span>{item.reason || 'Sem motivo informado'}</span><small>{date(item.at)}</small></li>)}</ul> : <p>Nenhum caso registrado.</p>}</div></section>}
  </>;
}

export function MembersSection() {
  const { data } = useDashboardContext();
  const [params, setParams] = useSearchParams();
  const userId = params.get('membro');
  if (!data.info?.online) return <BotOffline what="ver XP, economia e tempo em call e agir nos membros" />;
  return userId ? <MemberPage key={userId} userId={userId} onBack={() => setParams({})} /> : <Ranking onOpen={(id) => setParams({ membro: id })} />;
}
