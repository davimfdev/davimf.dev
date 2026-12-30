/** Chart.js pinta em canvas, onde `var()` não resolve: o token é lido do DOM. */
export function tokenColor(name: string, alpha: number): string {
  const channels = getComputedStyle(document.documentElement)
    .getPropertyValue(`--${name}`)
    .trim();
  return `rgb(${channels} / ${alpha})`;
}
