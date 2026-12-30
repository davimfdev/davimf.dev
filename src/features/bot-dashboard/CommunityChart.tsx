import { BarElement, CategoryScale, Chart, LinearScale, LineElement, PointElement, Tooltip } from 'chart.js';
import { useMemo } from 'react';
import { Bar, Line } from 'react-chartjs-2';
import { tokenColor } from '../../lib/tokenColor';
import type { CommunityReport } from './api';
import { count, shortDay } from './communityFormat';
import type { Metric } from './communityMetrics';

Chart.register(BarElement, CategoryScale, LinearScale, LineElement, PointElement, Tooltip);

const still = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Um gráfico por vez: a métrica escolhida, dia a dia, contra o período anterior alinhado pelo começo. */
export default function CommunityChart({ report, metric }: { report: CommunityReport; metric: Metric }) {
  const { data, options } = useMemo(() => {
    const accent = tokenColor('accent', 1);
    const muted = tokenColor('fg-muted', 1);
    const previous = report.previousPoints;
    const flow = metric.id === 'flow';
    const line = (color: string) => ({ borderColor: color, backgroundColor: color, borderWidth: 2, pointRadius: 0, pointHitRadius: 20, pointHoverRadius: 5, tension: 0, spanGaps: false });
    // Um dia isolado entre dois sem registro não forma linha: sem o ponto ele sumiria.
    const alone = (values: Array<number | null>) => values.map((value, index) => (value !== null && (values[index - 1] ?? null) === null && (values[index + 1] ?? null) === null ? 3 : 0));
    const values = (points: CommunityReport['points']) => points.map((point) => metric.value(point));
    const datasets = flow
      ? [{ label: 'Entraram', data: report.points.map(({ joins }) => joins), backgroundColor: accent, borderRadius: 3, maxBarThickness: 22 },
        { label: 'Saíram', data: report.points.map(({ leaves }) => (leaves === null ? null : -leaves)), backgroundColor: muted, borderRadius: 3, maxBarThickness: 22 }]
      : [{ label: 'Este período', data: values(report.points), ...line(accent), pointRadius: alone(values(report.points)) },
        ...(previous ? [{ label: 'Período anterior', data: values(previous), ...line(muted), borderWidth: 1.5, borderDash: [5, 4] }] : [])];
    const show = (value: number) => (flow ? count(Math.abs(value)) : metric.format(value));
    return {
      data: { labels: report.points.map(({ day }) => shortDay(day)), datasets },
      options: {
        responsive: true, maintainAspectRatio: false, animation: still() ? false as const : { duration: 240 },
        interaction: { mode: 'index' as const, intersect: false },
        scales: {
          x: { stacked: flow, grid: { display: false }, border: { color: tokenColor('fg', 0.14) }, ticks: { color: muted, maxRotation: 0, autoSkipPadding: 24 } },
          y: {
            stacked: flow, beginAtZero: metric.id !== 'members', ...(metric.id === 'retention' && { max: 1 }), border: { display: false }, grid: { color: tokenColor('fg', 0.07) },
            ticks: { color: muted, maxTicksLimit: 6, callback: (value: string | number) => show(Number(value)), ...(metric.whole && { precision: 0 }) },
          },
        },
        font: { family: 'Satoshi, ui-sans-serif, system-ui, sans-serif' },
        plugins: {
          legend: { display: false }, // outra página do site registra a do Chart.js; aqui a legenda é HTML
          tooltip: {
            backgroundColor: tokenColor('surface-3', 0.97), titleColor: tokenColor('fg', 1), bodyColor: tokenColor('fg-soft', 1), borderColor: tokenColor('fg', 0.14), borderWidth: 1,
            padding: 12, usePointStyle: true, boxPadding: 5,
            callbacks: {
              label: ({ dataset, parsed, dataIndex, datasetIndex }: { dataset: { label?: string }; parsed: { y: number | null }; dataIndex: number; datasetIndex: number }) =>
                `${!flow && datasetIndex === 1 && previous ? shortDay(previous[dataIndex].day) : dataset.label}: ${show(parsed.y ?? 0)}`,
            },
          },
        },
      },
    };
  }, [report, metric]);
  const label = `${metric.label}, dia a dia, de ${shortDay(report.from)} a ${shortDay(report.to)}. Os valores estão na tabela abaixo.`;
  return metric.id === 'flow'
    ? <Bar role="img" aria-label={label} data={data as never} options={options as never} />
    : <Line role="img" aria-label={label} data={data as never} options={options as never} />;
}
