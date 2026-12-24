/** WCAG 2.x contrast helpers. Test support, not exported from the kit's index. */
export type Rgb = [number, number, number];
export type Rgba = [number, number, number, number];

const clamp = (n: number) => Math.min(255, Math.max(0, n));

/** `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()` and `rgba()` (comma or space syntax) as [r, g, b, a]. */
export function parseColor(css: string): Rgba {
  const c = css.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(c);
  if (hex) {
    let h = hex[1];
    if (h.length === 3) h = [...h].map(x => x + x).join('');
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
  }
  const fn = /^rgba?\(\s*([^)]+?)\s*\)$/i.exec(c);
  if (fn) {
    const parts = fn[1].split(/\s*[,/]\s*|\s+/).filter(Boolean);
    if (parts.length === 3 || parts.length === 4) {
      const num = (p: string, scale: number) => (p.endsWith('%') ? (parseFloat(p) / 100) * scale : parseFloat(p));
      const vals = [num(parts[0], 255), num(parts[1], 255), num(parts[2], 255)];
      const a = parts.length === 4 ? num(parts[3], 1) : 1;
      if ([...vals, a].every(v => Number.isFinite(v))) return [vals[0], vals[1], vals[2], a];
    }
  }
  throw new Error(`Cannot parse color: ${css}`);
}

/** `fg` painted over the opaque `bg`. */
export function composite(fg: Rgba, bg: Rgb): Rgb {
  const a = fg[3];
  return [0, 1, 2].map(i => clamp(fg[i] * a + bg[i] * (1 - a))) as Rgb;
}

export function luminance([r, g, b]: Rgb): number {
  const [lr, lg, lb] = [r, g, b].map(v => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

export function contrastRatio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The color with its alpha replaced (multiplied by `alpha`), as `rgba()`. */
export function withAlpha(color: string, alpha: number): string {
  const [r, g, b, a] = parseColor(color);
  return `rgba(${r}, ${g}, ${b}, ${a * alpha})`;
}
