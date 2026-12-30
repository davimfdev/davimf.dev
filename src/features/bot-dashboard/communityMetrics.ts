import type { CommunityPoint, CommunityTotals } from './api';
import { count, percent, plural, voice } from './communityFormat';

export type Metric = {
  id: 'members' | 'flow' | 'active' | 'retention' | 'messages' | 'voice';
  label: string;
  /** Como o número é contado; aparece embaixo do gráfico. */
  how: string;
  value: (point: CommunityPoint) => number | null;
  total: (totals: CommunityTotals) => number | null;
  format: (value: number) => string;
  detail?: (totals: CommunityTotals) => string | null;
  /** `points`: a diferença entre duas porcentagens; `amount`: a diferença em si. O resto varia em %. */
  compare?: 'points' | 'amount';
  /** Sem casas decimais no eixo. */
  whole?: boolean;
};

const ratio = ({ joins, kept }: { joins: number; kept: number }) => (joins ? kept / joins : null);
const signed = (value: number) => (value > 0 ? `+${count(value)}` : count(value));

export const metrics: Metric[] = [
  {
    id: 'members', label: 'Membros', how: 'Total no fim de cada dia, com os bots.', whole: true, compare: 'amount',
    value: ({ members }) => members, total: ({ members }) => members, format: count,
  },
  {
    id: 'flow', label: 'Saldo de entradas', how: 'Quem entrou e quem saiu em cada dia, sem os bots. Quem volta conta como nova entrada.', whole: true, compare: 'amount',
    value: ({ joins, leaves }) => (joins === null || leaves === null ? null : joins - leaves), total: ({ joins, leaves }) => joins - leaves, format: signed,
    detail: ({ joins, leaves }) => `${plural(joins, 'entrou', 'entraram')} · ${plural(leaves, 'saiu', 'saíram')}`,
  },
  {
    id: 'active', label: 'Pessoas ativas', how: 'Pessoas diferentes que mandaram mensagem ou somaram tempo em call. O total conta cada pessoa uma vez no período; o gráfico, uma vez por dia.', whole: true,
    value: ({ active }) => active, total: ({ active }) => active, format: count,
  },
  {
    id: 'retention', label: 'Novos que ficam', how: 'De quem entrou, quantos seguiam no servidor 7 dias depois. Só conta quem já completou os 7 dias; o gráfico é a média das entradas de uma semana.', compare: 'points',
    value: ({ retention }) => retention, total: ({ kept7 }) => ratio(kept7), format: percent,
    detail: ({ kept7, kept30 }) => (kept7.joins ? `de ${plural(kept7.joins, 'entrada', 'entradas')}${kept30.joins ? ` · 30 dias: ${percent(kept30.kept / kept30.joins)}` : ''}` : null),
  },
  {
    id: 'messages', label: 'Mensagens', how: 'Mensagens de pessoas em canais e tópicos. O bot guarda só a quantidade, nunca o texto.', whole: true,
    value: ({ messages }) => messages, total: ({ messages }) => messages, format: count,
  },
  {
    id: 'voice', label: 'Tempo em call', how: 'Soma do tempo de cada pessoa, com as regras do ranking de call: mutado, sem fone ou no canal AFK não conta.',
    value: ({ voiceMs }) => voiceMs, total: ({ voiceMs }) => voiceMs, format: voice,
  },
];

/** A variação contra o período anterior; nulo quando não há com o que comparar. */
export function delta(metric: Metric, now: CommunityTotals, before: CommunityTotals | null): string | null {
  const current = metric.total(now);
  const past = before && metric.total(before);
  if (current === null || past === null) return null;
  if (current === past) return 'igual ao anterior';
  const arrow = current > past ? '↑' : '↓';
  if (metric.compare === 'amount') return `${arrow} ${count(Math.abs(current - past))}`;
  if (metric.compare === 'points') {
    const points = Math.round(current * 100) - Math.round(past * 100);
    return points === 0 ? 'igual ao anterior' : `${points > 0 ? '↑' : '↓'} ${Math.abs(points)} p.p.`;
  }
  if (past === 0) return null;
  const change = Math.round((Math.abs(current - past) / past) * 100);
  return change === 0 ? 'igual ao anterior' : `${arrow} ${count(change)}%`;
}
