import { AlertTriangle, RefreshCw } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { dashboardApi, describeError, type CommunityLive, type CommunityReport } from './api';
import { count, percent, plural, shortDay, voice } from './communityFormat';
import { delta, metrics, type Metric } from './communityMetrics';
import { useDashboardContext } from './dashboardContext';

const CommunityChart = lazy(() => import('./CommunityChart'));
const PERIODS = [7, 30, 90];
const WEEKDAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
/** A semana do ranking de call também começa na segunda. */
const WEEK = [1, 2, 3, 4, 5, 6, 0];

const Block = ({ id, title, note, action, children }: { id: string; title: string; note?: ReactNode; action?: ReactNode; children: ReactNode }) =>
  <section className="bd-block" aria-labelledby={id}><header><div><h3 id={id}>{title}</h3>{note && <small>{note}</small>}</div>{action}</header>{children}</section>;

function Choice<T extends string | number>({ label, options, value, onChange }: { label: string; options: Array<[T, string]>; value: T; onChange: (value: T) => void }) {
  return <div className="bd-choice" role="group" aria-label={label}>
    {options.map(([key, text]) => <button key={key} type="button" className="bd-button bd-button--quiet" aria-pressed={key === value} onClick={() => onChange(key)}>{text}</button>)}
  </div>;
}

/** O que falta nos dados, dito antes dos números para ninguém ler um buraco como queda. */
function Coverage({ report }: { report: CommunityReport }) {
  const missing = report.days - report.coverage.recorded;
  const late = report.since !== null && report.since > report.from;
  const notes = [
    late && `O bot começou a contar em ${shortDay(report.since!, { day: '2-digit', month: '2-digit', year: 'numeric' })}. Antes disso não há dados.`,
    !late && missing > 0 && `${plural(missing, 'dia ficou', 'dias ficaram')} sem registro porque o bot estava desligado.`,
    report.coverage.partial > 0 && `Em ${plural(report.coverage.partial, 'dia', 'dias')} o bot ficou parte do tempo desligado, então os números são menores que os reais.`,
    !report.comparable && 'A comparação aparece quando houver dois períodos completos.',
  ].filter(Boolean);
  return notes.length ? <p className="bd-quiet bd-coverage">{notes.join(' ')}</p> : null;
}

function Table({ report, metric }: { report: CommunityReport; metric: Metric }) {
  const flow = metric.id === 'flow';
  const cell = (value: number | null) => (value === null ? 'Sem registro' : metric.format(value));
  return <details className="bd-chart-table"><summary>Ver os valores em tabela</summary><div tabIndex={0} role="region" aria-label={`${metric.label} por dia`}><table>
    <thead><tr><th scope="col">Dia</th>{flow ? <><th scope="col">Entraram</th><th scope="col">Saíram</th></> : <th scope="col">{metric.label}</th>}
      {!flow && report.previousPoints && <th scope="col">Período anterior</th>}</tr></thead>
    <tbody>{report.points.map((point, index) => <tr key={point.day}><th scope="row">{shortDay(point.day)}</th>
      {flow ? <><td>{point.joins === null ? 'Sem registro' : count(point.joins)}</td><td>{point.leaves === null ? 'Sem registro' : count(point.leaves)}</td></> : <td>{cell(metric.value(point))}</td>}
      {!flow && report.previousPoints && <td>{cell(metric.value(report.previousPoints[index]))}</td>}</tr>)}</tbody>
  </table></div></details>;
}

function Heat({ heat }: { heat: CommunityReport['heat'] }) {
  const [kind, setKind] = useState<'text' | 'voice'>('text');
  const [over, setOver] = useState<[number, number] | null>(null);
  const read = (weekday: number, hour: number) => heat[weekday][hour]?.[kind === 'text' ? 0 : 1] ?? null;
  const cells = WEEK.flatMap((weekday) => Array.from({ length: 24 }, (_, hour) => ({ weekday, hour, value: read(weekday, hour) ?? 0 })));
  const peak = cells.reduce((best, cell) => (cell.value > best.value ? cell : best));
  const say = (value: number) => (kind === 'text' ? plural(value, 'mensagem', 'mensagens') : voice(value));
  const at = (weekday: number, hour: number) => `${WEEKDAYS[weekday]}, das ${hour}h às ${hour + 1}h`;
  const shown = over && read(...over);
  return <Block id="bd-heat-title" title="Horários de maior atividade" note={over ? `${at(...over)}: ${shown === null ? 'sem registro' : `${say(shown)} em média`}`
    : peak.value > 0 ? `Pico: ${at(peak.weekday, peak.hour).toLowerCase()}, ${say(peak.value)} em média` : 'Nenhuma atividade registrada neste período'}
    action={<Choice label="Tipo de atividade" options={[['text', 'Texto'], ['voice', 'Voz']]} value={kind} onChange={setKind} />}>
    <div className="bd-heat" tabIndex={0} role="region" aria-label="Atividade por dia da semana e hora"><table onPointerLeave={() => setOver(null)}>
      <thead><tr><td />{Array.from({ length: 24 }, (_, hour) => <th key={hour} scope="col">{hour % 3 === 0 ? `${hour}h` : <span className="sr-only">{hour}h</span>}</th>)}</tr></thead>
      <tbody>{WEEK.map((weekday) => <tr key={weekday}><th scope="row"><abbr title={WEEKDAYS[weekday]}>{WEEKDAYS[weekday].slice(0, 3)}</abbr></th>
        {Array.from({ length: 24 }, (_, hour) => {
          const value = read(weekday, hour);
          return <td key={hour} data-empty={value === null || undefined} style={value ? { '--heat': 0.12 + 0.88 * (value / peak.value) } as React.CSSProperties : undefined}
            onPointerEnter={() => setOver([weekday, hour])}><span className="sr-only">{value === null ? 'sem registro' : say(value)}</span></td>;
        })}</tr>)}</tbody>
    </table></div>
  </Block>;
}

/** Barra horizontal com o nome e o valor escritos; a barra só ajuda a comparar. */
const Bars = ({ rows }: { rows: Array<{ key: string; name: ReactNode; value: number; text: string }> }) => {
  const max = Math.max(...rows.map(({ value }) => value), 1);
  return <ul className="bd-meters">{rows.map((row) => <li key={row.key}><span>{row.name}</span><b>{row.text}</b><i aria-hidden="true" style={{ width: `${(row.value / max) * 100}%` }} /></li>)}</ul>;
};

function Channels({ report }: { report: CommunityReport }) {
  const { channels } = useDashboardContext();
  const name = (id: string) => channels.find((channel) => channel.id === id)?.name ?? 'Canal apagado';
  const list = (title: string, empty: string, rows: ReactNode) => <div><h4>{title}</h4>{rows ?? <p className="bd-quiet">{empty}</p>}</div>;
  return <Block id="bd-channels-title" title="Canais mais usados"><div className="bd-split">
    {list('Texto', 'Nenhuma mensagem no período.', report.topText.length ? <Bars rows={report.topText.map((c) => ({ key: c.id, name: `# ${name(c.id)}`, value: c.messages, text: count(c.messages) }))} /> : null)}
    {list('Voz', 'Ninguém em call no período.', report.topVoice.length ? <Bars rows={report.topVoice.map((c) => ({ key: c.id, name: name(c.id), value: c.voiceMs, text: voice(c.voiceMs) }))} /> : null)}
  </div></Block>;
}

function Invites({ report }: { report: CommunityReport }) {
  const { rows, unknown, more } = report.invites;
  const total = report.totals.joins;
  return <Block id="bd-invites-title" title="De onde vieram" note={total > 0 && `Convite identificado em ${count(total - unknown)} de ${plural(total, 'entrada', 'entradas')}`}>
    {rows.length > 0 && <div className="bd-invites" tabIndex={0} role="region" aria-label="Entradas por convite"><table>
      <thead><tr><th scope="col">Convite</th><th scope="col">Entraram</th><th scope="col">Continuam</th></tr></thead>
      <tbody>{rows.map((row) => <tr key={`${row.source}:${row.code}`}><th scope="row">{row.source === 'vanity' ? 'URL do servidor' : row.inviter ?? 'Sem dono'}<small>{row.code}</small></th>
        <td>{count(row.joins)}</td><td>{count(row.stayed)} <small>{percent(row.stayed / row.joins)}</small></td></tr>)}</tbody>
    </table></div>}
    {more > 0 && <p className="bd-quiet">E mais {plural(more, 'convite', 'convites')}.</p>}
    <p className="bd-quiet">{total === 0 ? 'Ninguém entrou neste período.'
      : unknown > 0 ? `${plural(unknown, 'entrada ficou', 'entradas ficaram')} sem convite identificado: o Discord não informa qual foi, e o bot só atribui quando não há dúvida. Ele precisa da permissão Gerenciar Servidor.` : null}</p>
  </Block>;
}

function Levels({ levels }: { levels: Array<[number, number | null, number]> }) {
  const total = levels.reduce((sum, [, , people]) => sum + people, 0);
  return <Block id="bd-levels-title" title="Níveis" note={total > 0 && `${plural(total, 'pessoa', 'pessoas')} com XP, hoje`}>
    {total > 0 ? <Bars rows={levels.map(([from, to, people]) => ({ key: String(from), name: to === null ? `${from} ou mais` : from === to ? `Nível ${from}` : `${from} a ${to}`, value: people, text: count(people) }))} />
      : <p className="bd-quiet">Ninguém ganhou XP ainda.</p>}
  </Block>;
}

function Vips({ report, names }: { report: CommunityReport; names: Record<string, string> }) {
  const { active, before, expiring } = report.vips;
  const change = active - before;
  return <Block id="bd-vips-title" title="VIPs" note={`${plural(active, 'ativo', 'ativos')}${change ? ` · ${change > 0 ? '+' : '−'}${Math.abs(change)} desde ${shortDay(report.from)}` : ''}`}
    action={<Link className="bd-link" to="../vip">Abrir VIP</Link>}>
    {expiring.length ? <ul className="bd-expiring">{expiring.map((vip) => <li key={vip.userId}><span>{names[vip.userId] ?? `ID ${vip.userId}`}<small>{vip.plan}</small></span>
      <time dateTime={vip.expiresAt}>vence {new Date(vip.expiresAt).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', '')}</time></li>)}</ul>
      : <p className="bd-quiet">Nenhum vence nos próximos 30 dias.</p>}
  </Block>;
}

/** Só módulos ligados e com movimento; quem cuida do assunto é a página de cada um. */
function Modules({ modules }: { modules: CommunityReport['modules'] }) {
  const { moduleOn } = useDashboardContext();
  const money = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const items: Array<[string, string, string]> = [
    ['Tickets', 'tickets', plural(modules.Tickets?.opened ?? 0, 'ticket aberto', 'tickets abertos')],
    ['Sales', 'products', `${plural(modules.Sales?.approved ?? 0, 'orçamento aprovado', 'orçamentos aprovados')}, ${money(modules.Sales?.cents ?? 0)}`],
    ['Facs', 'actions', plural(modules.Facs?.actions ?? 0, 'ação da facção', 'ações da facção')],
  ];
  const shown = items.filter(([key]) => modules[key] && moduleOn(key));
  return shown.length ? <p className="bd-modules"><span>No mesmo período:</span>{shown.map(([key, to, text]) => <Link key={key} to={`../${to}`}>{text}</Link>)}</p> : null;
}

function Report({ report, live }: { report: CommunityReport; live: CommunityLive | null }) {
  const [chosen, setChosen] = useState<Metric['id']>('members');
  const metric = metrics.find(({ id }) => id === chosen)!;
  const empty = metric.id !== 'flow' && report.points.every((point) => metric.value(point) === null);
  const levels = live?.state?.levels;
  const vips = <Vips report={report} names={live?.state?.vipNames ?? {}} />;
  return <>
    <Coverage report={report} />
    <div className="bd-metrics" role="group" aria-label="Número mostrado no gráfico">{metrics.map((item) => {
      const value = item.total(report.totals);
      const change = delta(item, report.totals, report.previousTotals);
      return <button key={item.id} type="button" aria-pressed={item.id === chosen} onClick={() => setChosen(item.id)}>
        <span>{item.label}</span><strong>{value === null ? '–' : item.format(value)}</strong>
        <small>{[change, item.detail?.(report.totals)].filter(Boolean).join(' · ') || (value === null ? 'Ainda sem dados' : '')}</small></button>;
    })}</div>
    <div className="bd-chart">
      <p className="bd-legend">{metric.id === 'flow' ? <><span>Entraram</span><span className="is-muted">Saíram</span></>
        : <><span>Este período</span>{report.previousPoints && <span className="is-muted is-dashed">Período anterior</span>}</>}</p>
      <div className="bd-chart-canvas">{empty ? <p className="bd-quiet">{metric.id === 'retention' ? 'Ninguém que entrou no período completou 7 dias ainda.' : 'Sem dados neste período.'}</p>
        : <Suspense fallback={null}><CommunityChart report={report} metric={metric} /></Suspense>}</div>
      <p className="bd-quiet">{metric.how}</p>
      <Table report={report} metric={metric} />
    </div>
    <Modules modules={report.modules} />
    <Heat heat={report.heat} />
    <Channels report={report} />
    <div className="bd-split"><div><Invites report={report} />{levels && vips}</div>{levels ? <Levels levels={levels} /> : vips}</div>
  </>;
}

/** Histórico do servidor por 7, 30 ou 90 dias completos. O período fica na URL, para o link abrir igual. */
export function CommunityHistory({ live }: { live: CommunityLive | null }) {
  const { guildId } = useDashboardContext();
  const [params, setParams] = useSearchParams();
  const asked = Number(params.get('dias'));
  const days = PERIODS.includes(asked) ? asked : 30;
  const [report, setReport] = useState<CommunityReport | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async (signal?: AbortSignal) => {
    setError('');
    try {
      const next = await dashboardApi.community(guildId, days, signal);
      if (!signal?.aborted) setReport(next);
    } catch (cause) { if (!signal?.aborted) setError(describeError(cause)); }
  }, [guildId, days]);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const loading = !error && report?.days !== days;
  const nothing = report && report.coverage.recorded === 0;
  return <section className="bd-history" aria-labelledby="bd-history-title" aria-busy={loading}>
    <header><div><h2 id="bd-history-title">Histórico</h2><small>{report ? `${shortDay(report.from)} a ${shortDay(report.to)}, só dias completos` : 'Só dias completos'}</small></div>
      <Choice label="Período" options={PERIODS.map((period) => [period, `${period} dias`])} value={days}
        onChange={(next) => setParams((current) => { current.set('dias', String(next)); return current; }, { replace: true, preventScrollReset: true })} /></header>
    {error ? <div className="bd-guidance" role="alert"><AlertTriangle /><div><strong>O histórico não carregou</strong><p>{error}</p>
      <button type="button" className="bd-button bd-button--quiet" onClick={() => void load()}><RefreshCw /> Tentar de novo</button></div></div>
      : !report ? <div className="bd-skeleton-list" role="status"><span /><span /><i className="sr-only">Carregando o histórico…</i></div>
        : nothing ? <div className="bd-empty"><h3>{report.since ? 'Nenhum dia completo neste período' : 'Ainda não há histórico'}</h3><p>{report.since
          ? report.since > report.to ? 'A contagem começou hoje. O primeiro dia completo aparece amanhã.' : 'O bot ficou desligado nesses dias. Escolha um período maior para ver os números antigos.'
          : 'O bot conta a partir do momento em que esta versão é ligada; o que aconteceu antes não pode ser recuperado. O primeiro dia completo aparece no dia seguinte.'}</p></div>
          : <div className="bd-history-body" data-loading={loading || undefined}><Report report={report} live={live} /></div>}
  </section>;
}
