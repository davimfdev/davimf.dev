import { useState, type KeyboardEvent, type PointerEvent } from 'react';

/** Matiz de 0 a 360; saturação e brilho de 0 a 1. */
type Hsv = { h: number; s: number; v: number };

const DATA_PALETTE_PRESETS = ['#5865F2', '#3498DB', '#1ABC9C', '#2ECC71', '#F1C40F', '#E67E22', '#E74C3C', '#EB459E', '#9B59B6', '#FFFFFF', '#2B2D31'];
const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** Lê `#5865F2`, `5865f2` ou a forma curta `#58f`. */
export function parseHex(text: string): string | null {
  const digits = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(text.trim())?.[1];
  if (!digits) return null;
  return `#${digits.length === 3 ? digits.replace(/./g, '$&$&') : digits}`.toUpperCase();
}

export function hexToHsv(hex: string): Hsv {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
  const v = Math.max(r, g, b);
  const range = v - Math.min(r, g, b);
  const h = range === 0 ? 0 : v === r ? ((g - b) / range + 6) % 6 : v === g ? (b - r) / range + 2 : (r - g) / range + 4;
  return { h: h * 60, s: v === 0 ? 0 : range / v, v };
}

export function hsvToHex({ h, s, v }: Hsv): string {
  const part = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255).toString(16).padStart(2, '0');
  };
  return `#${part(5)}${part(3)}${part(1)}`.toUpperCase();
}

/** Cor pelo seletor ou digitando o código. */
export function ColorField({ id, label, value, disabled, onChange }: {
  id: string; label: string; value: string; disabled: boolean; onChange: (hex: string) => void;
}) {
  const current = value.toUpperCase();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState<string | null>(null);
  const [picked, setPicked] = useState<Hsv>(() => hexToHsv(current));
  // Preto e cinza não têm matiz: enquanto a cor for a escolhida aqui, vale a posição guardada.
  const hsv = hsvToHex(picked) === current ? picked : hexToHsv(current);

  const pick = (change: Partial<Hsv>) => {
    const next = { ...hsv, ...change };
    setPicked(next); setTyped(null); onChange(hsvToHex(next));
  };
  const commit = () => {
    const hex = parseHex(typed ?? '');
    if (hex && hex !== current) onChange(hex);
    setTyped(null);
  };
  const drag = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled || !(event.buttons & 1)) return;
    const area = event.currentTarget.getBoundingClientRect();
    pick({ s: clamp((event.clientX - area.left) / area.width), v: clamp(1 - (event.clientY - area.top) / area.height) });
  };
  const onAreaKey = (event: KeyboardEvent) => {
    const [s, v] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key] ?? [0, 0];
    if (disabled || (!s && !v)) return;
    event.preventDefault();
    const step = event.shiftKey ? 0.1 : 0.02;
    pick({ s: clamp(hsv.s + s * step), v: clamp(hsv.v + v * step) });
  };

  return <>
    <button type="button" className="bd-color-swatch" style={{ background: current }} disabled={disabled} aria-label={`${label}: abrir seletor`}
      aria-expanded={open} aria-controls={`${id}-picker`} onClick={() => setOpen(!open)} />
    <input id={id} type="text" className="bd-color-hex" aria-label={`${label}: código hex`} spellCheck={false} autoComplete="off" disabled={disabled}
      value={typed ?? current} aria-invalid={typed !== null && !parseHex(typed)}
      onChange={(event) => {
        const text = event.target.value;
        const hex = parseHex(text);
        setTyped(text);
        if (hex && text.trim().replace('#', '').length === 6) onChange(hex); // a forma curta espera sair do campo: pode ser o começo de seis dígitos
      }}
      onBlur={commit}
      onKeyDown={(event) => { if (event.key === 'Enter' && typed !== null && parseHex(typed) !== current) { event.preventDefault(); commit(); } }} />
    {open && <div id={`${id}-picker`} className="bd-color-picker" role="group" aria-label={`Seletor: ${label}`}>
      <div className="bd-color-area" role="slider" tabIndex={disabled ? -1 : 0} aria-label="Saturação e brilho" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(hsv.s * 100)}
        aria-valuetext={`Saturação ${Math.round(hsv.s * 100)}%, brilho ${Math.round(hsv.v * 100)}%`}
        style={{ background: `linear-gradient(to top, black, transparent), linear-gradient(to right, white, hsl(${hsv.h} 100% 50%))` }}
        onPointerDown={(event) => { event.currentTarget.setPointerCapture?.(event.pointerId); drag(event); }} onPointerMove={drag} onKeyDown={onAreaKey}>
        <i style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: current }} />
      </div>
      <input type="range" className="bd-color-hue" aria-label="Matiz" min={0} max={359} value={Math.round(hsv.h) % 360} disabled={disabled}
        style={{ background: 'linear-gradient(to right, red, yellow, lime, cyan, blue, magenta, red)' }} onChange={(event) => pick({ h: Number(event.target.value) })} />
      <div className="bd-color-presets">{DATA_PALETTE_PRESETS.map((hex) => <button key={hex} type="button" className="bd-color-swatch" style={{ background: hex }} disabled={disabled}
        aria-label={`Usar ${hex}`} aria-pressed={hex === current} onClick={() => { setTyped(null); onChange(hex); }} />)}</div>
    </div>}
  </>;
}
