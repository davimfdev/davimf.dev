export const count = (value: number) => Math.round(value).toLocaleString('pt-BR');

export function voice(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  return minutes < 60 ? `${minutes} min` : `${(minutes / 60).toLocaleString('pt-BR', { maximumFractionDigits: minutes < 600 ? 1 : 0 })} h`;
}

export const percent = (ratio: number) => `${Math.round(ratio * 100)}%`;

/** `day` é só uma data (AAAA-MM-DD): lida em UTC, não volta um dia no fuso do Brasil. */
export const shortDay = (day: string, options: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short' }) =>
  new Date(day).toLocaleDateString('pt-BR', { timeZone: 'UTC', ...options }).replace('.', '');

export const plural = (n: number, one: string, many: string) => `${count(n)} ${n === 1 ? one : many}`;
