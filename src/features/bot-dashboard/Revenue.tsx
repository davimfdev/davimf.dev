import { useCallback, useEffect, useState } from 'react';
import { describeError } from './api';
import { Download } from 'lucide-react';
import { useDashboardContext } from './dashboardContext';
import { money } from './format';

type Report = {
  totalCents: number; count: number; averageCents: number; discountCents: number;
  /** Um bot ainda não atualizado não manda estes. */
  feeCents?: number; unknownFees?: number; refundedCents?: number; netCents?: number;
  days: Array<{ day: string; cents: number }>; sellers: Array<{ name: string; cents: number }>; products: Array<{ name: string; quantity: number }>;
};

const PERIODS = ['7', '30', '90'];
const date = (day: string) => day.split('-').reverse().slice(0, 2).join('/');

/** As vendas confirmadas da loja, do /pix e do /orçamento. */
export function RevenueSection() {
  const { runAction } = useDashboardContext();
  const [period, setPeriod] = useState('30');
  const [report, setReport] = useState<Report | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(true);
  const load = useCallback(async (days: string) => {
    setPeriod(days); setBusy(true); setStatus('Consultando o bot…');
    try { setReport(JSON.parse(await runAction('store-report', { days })) as Report); setStatus(''); }
    catch (reason) { setReport(null); setStatus(describeError(reason)); }
    finally { setBusy(false); }
  }, [runAction]);
  useEffect(() => { void load('30'); }, [load]);
  const download = async () => {
    setBusy(true); setStatus('Preparando a planilha…');
    try {
      const csv = await runAction('store-csv', { days: period });
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      Object.assign(document.createElement('a'), { href: url, download: `vendas-${period}-dias.csv` }).click();
      URL.revokeObjectURL(url); setStatus('Planilha baixada.');
    } catch (reason) { setStatus(describeError(reason)); }
    finally { setBusy(false); }
  };

  return <>
    <div className="bd-periods" role="group" aria-label="Período">
      {PERIODS.map((days) => <button key={days} type="button" className="bd-button bd-button--quiet" aria-pressed={period === days} disabled={busy} onClick={() => void load(days)}>{days} dias</button>)}
      {report?.netCents != null && report.count > 0 && <button type="button" className="bd-button bd-button--quiet" disabled={busy} onClick={() => void download()}><Download /> Baixar planilha</button>}
      <span role="status">{status}</span>
    </div>
    {report && <>
      <section className="bd-editor" aria-label="Resumo" aria-busy={busy}>
        <dl className="bd-figures">
          <div><dt>Faturamento</dt><dd>{money(report.totalCents)}</dd></div>
          {report.netCents != null && <>
            <div><dt>Receita líquida</dt><dd>{money(report.netCents)}</dd></div>
            <div><dt>Taxas</dt><dd>{money(report.feeCents ?? 0)}</dd></div>
            <div><dt>Devoluções</dt><dd>{money(report.refundedCents ?? 0)}</dd></div>
          </>}
          <div><dt>Vendas</dt><dd>{report.count.toLocaleString('pt-BR')}</dd></div>
          <div><dt>Valor médio</dt><dd>{money(report.averageCents)}</dd></div>
          <div><dt>Descontos dados</dt><dd>{money(report.discountCents)}</dd></div>
        </dl>
        {report.count === 0 ? <p className="bd-guidance">Nenhuma venda confirmada neste período.</p> : <DailyBars days={report.days} />}
      </section>
      {report.products.length > 0 && <Ranking title="Mais vendidos" rows={report.products.map(({ name, quantity }) => [name, quantity.toLocaleString('pt-BR')])} head={['Produto', 'Unidades']} />}
      {report.sellers.length > 0 && <Ranking title="Por vendedor" rows={report.sellers.map(({ name, cents }) => [name, money(cents)])} head={['Vendedor', 'Valor']} />}
      <p className="bd-guidance">Conta as vendas confirmadas pela loja, pelo /pix e pelo /orçamento desde que esta função existe.{report.netCents == null ? ' Não desconta taxas nem devoluções.' : ` A receita líquida é o que sobrou depois das taxas e das devoluções; as comissões não entram nela.${report.unknownFees ? ` Em ${report.unknownFees} ${report.unknownFees === 1 ? 'venda' : 'vendas'} o serviço ainda não informou a taxa, então ela pode ser menor.` : ''}`}</p>
    </>}
  </>;
}

function DailyBars({ days }: { days: Report['days'] }) {
  const top = days.reduce((best, item) => (item.cents > best.cents ? item : best));
  const [active, setActive] = useState<Report['days'][number] | null>(null);
  const shown = active ?? top;
  return <figure className="bd-bars">
    <figcaption><strong>Por dia</strong><span>{active ? date(shown.day) : `Melhor dia, ${date(shown.day)}`}: {money(shown.cents)}</span></figcaption>
    <div className="bd-bars-plot" aria-hidden="true" onMouseLeave={() => setActive(null)}>
      {days.map((item) => <div key={item.day} className={item === active ? 'is-active' : undefined} onMouseEnter={() => setActive(item)} onClick={() => setActive(item)}><i style={{ height: `${(item.cents / top.cents) * 100}%` }} /></div>)}
    </div>
    <div className="bd-bars-axis" aria-hidden="true"><span>{date(days[0].day)}</span><span>{date(days[days.length - 1].day)}</span></div>
    <details><summary>Ver em tabela</summary><Table head={['Dia', 'Valor']} rows={days.filter(({ cents }) => cents > 0).reverse().map(({ day, cents }) => [date(day), money(cents)])} /></details>
  </figure>;
}

function Ranking({ title, head, rows }: { title: string; head: string[]; rows: string[][] }) {
  return <section className="bd-editor" aria-label={title}><header><div><h2>{title}</h2></div></header><Table head={head} rows={rows} /></section>;
}

function Table({ head, rows }: { head: string[]; rows: string[][] }) {
  return <table className="bd-figures-table"><thead><tr>{head.map((text) => <th key={text} scope="col">{text}</th>)}</tr></thead>
    <tbody>{rows.map(([name, value], index) => <tr key={index}><td>{name}</td><td>{value}</td></tr>)}</tbody></table>;
}
