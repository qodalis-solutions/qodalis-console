/**
 * The diagram as a file that stands alone: an SVG with the current theme's colours written into it (no CSS variables, no
 * stylesheet), and a PNG drawn from that SVG.
 */
import { effectiveRects, framesFor, routesFor } from './DiagramCanvas';
import type { LayoutResult, Point } from './layout';
import {
  BOX_PADDING, HEADER_FONT, HEADER_HEIGHT, MARK_WIDTH, ROW_HEIGHT, fit, rowSpace,   type Box, type DiagramModel, type Mark,
} from './model';
import { endMarks, pathOf } from './route';

/** The theme colours the diagram uses, as colour texts. */
export const PALETTE_TOKENS = ['background', 'popover', 'control', 'border', 'heading', 'text', 'muted', 'subtle', 'primary', 'info', 'warning', 'accent', 'surface'] as const;
export type PaletteToken = (typeof PALETTE_TOKENS)[number];
export type Palette = Record<PaletteToken, string>;

const FALLBACK: Palette = {
  background: '#0f1524', popover: '#1a2233', control: 'rgba(255, 255, 255, 0.09)', border: '#2c3648', heading: '#ffffff',
  text: 'rgba(255, 255, 255, 0.87)', muted: 'rgba(255, 255, 255, 0.66)', subtle: 'rgba(255, 255, 255, 0.54)', primary: '#8a95f8',
  info: '#5ea9ff', warning: '#f08a42', accent: '#a78bfa', surface: 'rgba(255, 255, 255, 0.05)',
};

/** The colours of the theme in effect at `element` (its `--qcli-*` custom properties). */
export function readPalette(element: Element): Palette {
  const style = getComputedStyle(element);
  const out = { ...FALLBACK };
  for (const token of PALETTE_TOKENS) {
    const value = style.getPropertyValue(`--qcli-${token.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}`).trim();
    if (value) out[token] = value;
  }
  return out;
}

/** A colour text as the hex colour and the opacity SVG tools all read (`rgba(255, 255, 255, 0.5)` becomes `#ffffff` and 0.5). */
export function splitColor(text: string): { color: string; opacity: number } {
  const value = text.trim();
  const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i.exec(value);
  if (rgb) {
    const hex = [rgb[1], rgb[2], rgb[3]].map(n => Math.max(0, Math.min(255, Math.round(Number(n)))).toString(16).padStart(2, '0')).join('');
    const a = rgb[4] === undefined ? 1 : rgb[4].endsWith('%') ? Number.parseFloat(rgb[4]) / 100 : Number(rgb[4]);
    return { color: `#${hex}`, opacity: Math.max(0, Math.min(1, a)) };
  }
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(value);
  if (short) return { color: `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`, opacity: 1 };
  const long = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(value);
  if (long) return { color: `#${long[1].toLowerCase()}`, opacity: long[2] ? parseInt(long[2], 16) / 255 : 1 };
  return { color: value, opacity: 1 };
}

/** A character an XML 1.0 file may not hold: a control character or half of a surrogate pair. */
// eslint-disable-next-line no-control-regex
const INVALID_XML = /^(?:[\u0000-\u0008\u000B\u000C\u000E-\u001F\uD800-\uDFFF\uFFFE\uFFFF])$/;
/** Text for an SVG: markup characters escaped, and what XML cannot hold written as U+FFFD (a name may be anything the database allows). */
const escape = (text: string) => Array.from(text, ch => (INVALID_XML.test(ch) ? '\uFFFD' : ch)).join('').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (n: number) => String(Math.round(n * 100) / 100);
const FAMILY = 'system-ui, -apple-system, &quot;Segoe UI&quot;, Roboto, sans-serif';

export interface ExportedSvg {
  svg: string;
  width: number;
  height: number;
}

export interface ExportLabels {
  view: string;
  mark: Record<Mark, string>;
  more: (count: number) => string;
  notLoaded: (count: number) => string;
}

/** The whole diagram (not what is in view) as an SVG text; `palette` gives the colours. */
export function diagramSvg(model: DiagramModel, layout: LayoutResult, positions: Readonly<Record<string, Point>>, palette: Palette, labels: ExportLabels): ExportedSvg {
  const rects = effectiveRects(layout, positions);
  const routes = routesFor(model, layout, rects);
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const grow = (x: number, y: number) => {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  };
  const frames = framesFor(layout.regions, rects);
  for (const r of [...rects.values(), ...frames.map(f => f.rect)]) {
    grow(r.x, r.y);
    grow(r.x + r.width, r.y + r.height);
  }
  for (const route of routes.values()) for (const p of route.points) grow(p.x, p.y);
  if (x0 === Infinity) {
    x0 = 0;
    y0 = 0;
    x1 = 200;
    y1 = 100;
  }
  const margin = 32;
  const width = Math.ceil(x1 - x0 + margin * 2);
  const height = Math.ceil(y1 - y0 + margin * 2);

  const paint = (token: PaletteToken, kind: 'fill' | 'stroke', extra = 1) => {
    const { color, opacity } = splitColor(palette[token]);
    const o = opacity * extra;
    return `${kind}="${color}"${o < 1 ? ` ${kind}-opacity="${num(o)}"` : ''}`;
  };
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${FAMILY}">`);
  out.push(`<rect width="${width}" height="${height}" ${paint('background', 'fill')}/>`);
  out.push(`<g transform="translate(${num(margin - x0)} ${num(margin - y0)})">`);
  const tints: PaletteToken[] = ['primary', 'accent', 'info', 'warning'];
  frames.forEach((frame, i) => {
    out.push(`<rect x="${num(frame.rect.x)}" y="${num(frame.rect.y)}" width="${num(frame.rect.width)}" height="${num(frame.rect.height)}" rx="16" ${paint(tints[i % tints.length], 'fill', 0.07)} ${paint(tints[i % tints.length], 'stroke', 0.4)} stroke-width="1.4"/>`);
    out.push(`<text x="${num(frame.rect.x + 16)}" y="${num(frame.rect.y + 22)}" font-size="14" font-weight="600" ${paint('muted', 'fill')}>${escape(frame.id)}</text>`);
  });
  for (const edge of model.edges) {
    const route = routes.get(edge.id);
    if (!route) continue;
    const many = endMarks(route.points[0], route.fromSide);
    const one = endMarks(route.points[route.points.length - 1], route.toSide);
    const dash = edge.nullable ? ' stroke-dasharray="6 4"' : '';
    out.push(`<path d="${pathOf(route.points)}" fill="none" ${paint('muted', 'stroke')} stroke-width="1.4" stroke-linejoin="round"${dash}/>`);
    out.push(`<path d="${many.foot}${one.bar}" fill="none" ${paint('muted', 'stroke')} stroke-width="1.4" stroke-linecap="round"/>`);
  }
  const markColor: Record<Mark, PaletteToken> = { PK: 'warning', FK: 'info', UQ: 'accent' };
  for (const box of model.boxes) {
    const r = rects.get(box.id);
    if (r) out.push(boxSvg(box, r.x, r.y, paint, markColor, labels));
  }
  out.push('</g></svg>');
  return { svg: out.join('\n'), width, height };
}

type Paint = (token: PaletteToken, kind: 'fill' | 'stroke', extra?: number) => string;

function boxSvg(box: Box, x: number, y: number, paint: Paint, markColor: Record<Mark, PaletteToken>, labels: ExportLabels): string {
  const w = box.width;
  const s: string[] = [];
  s.push(`<g transform="translate(${num(x)} ${num(y)})"><title>${escape(box.id)}</title>`);
  s.push(`<rect width="${w}" height="${box.height}" rx="9" ${paint('popover', 'fill')} ${paint('border', 'stroke')} stroke-width="1.2"/>`);
  s.push(`<path d="M0 ${HEADER_HEIGHT}V9a9 9 0 0 1 9-9H${w - 9}a9 9 0 0 1 9 9V${HEADER_HEIGHT}Z" ${paint('control', 'fill')}/>`);
  const title = fit(box.label, w - BOX_PADDING * 2 - (box.view ? 44 : 0), HEADER_FONT);
  s.push(`<text x="${BOX_PADDING}" y="${HEADER_HEIGHT / 2 + 4.5}" font-size="13" font-weight="600" ${paint('heading', 'fill')}>${escape(title)}</text>`);
  if (box.view) {
    s.push(`<g transform="translate(${w - BOX_PADDING - 38} 8)"><rect width="38" height="16" rx="8" ${paint('info', 'fill', 0.18)}/><text x="19" y="11.5" text-anchor="middle" font-size="9.5" font-weight="600" ${paint('info', 'fill')}>${escape(labels.view)}</text></g>`);
  }
  s.push(`<line x1="0" x2="${w}" y1="${HEADER_HEIGHT}" y2="${HEADER_HEIGHT}" ${paint('border', 'stroke')}/>`);
  for (const f of box.fields) {
    const top = HEADER_HEIGHT + f.top;
    const space = rowSpace(box, f);
    const primary = f.marks.includes('PK');
    s.push(`<text x="${BOX_PADDING}" y="${top + 14}" font-size="12"${primary ? ' font-weight="600"' : ''} ${paint(primary ? 'heading' : 'text', 'fill')}>${escape(fit(f.name, space.name))}</text>`);
    const typeX = w - BOX_PADDING - f.marks.length * (MARK_WIDTH + 3) - (f.marks.length ? 4 : 0);
    if (box.showTypes) s.push(`<text x="${typeX}" y="${top + 14}" font-size="11" text-anchor="end" ${paint('subtle', 'fill')}>${escape(fit(f.type, space.type))}</text>`);
    let markX = w - BOX_PADDING - f.marks.length * (MARK_WIDTH + 3) + 3;
    for (const mark of f.marks) {
      s.push(`<g transform="translate(${markX} ${top + 3})"><rect width="${MARK_WIDTH}" height="14" rx="4" ${paint(markColor[mark], 'fill', 0.18)}/><text x="${MARK_WIDTH / 2}" y="10.5" text-anchor="middle" font-size="9" font-weight="700" ${paint(markColor[mark], 'fill')}>${mark}</text></g>`);
      markX += MARK_WIDTH + 3;
    }
  }
  let row = box.fields.length;
  if (box.capped > 0) {
    s.push(`<text x="${w / 2}" y="${HEADER_HEIGHT + row * ROW_HEIGHT + 15}" text-anchor="middle" font-size="11" ${paint('primary', 'fill')}>${escape(labels.more(box.capped))}</text>`);
    row++;
  }
  if (box.notLoaded > 0) {
    s.push(`<text x="${w / 2}" y="${HEADER_HEIGHT + row * ROW_HEIGHT + 15}" text-anchor="middle" font-size="11" ${paint('subtle', 'fill')}>${escape(labels.notLoaded(box.notLoaded))}</text>`);
  }
  s.push('</g>');
  return s.join('');
}

/** The largest side of the PNG (browsers refuse a canvas beyond about 16k px). */
const MAX_SIDE = 16000;

/** The PNG could not be made (the diagram does not draw, no canvas, no image): the page says so in its own words. */
export class PngFailure extends Error {}

/** The SVG drawn at `scale` (2: twice the size) on a canvas, as a PNG; the scale shrinks for a very large diagram. */
export async function svgToPng(svg: string, width: number, height: number, scale = 2): Promise<Blob> {
  const s = Math.min(scale, MAX_SIDE / Math.max(width, height));
  const image = new Image();
  const loaded = new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new PngFailure());
  });
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await loaded;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * s));
  canvas.height = Math.max(1, Math.round(height * s));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new PngFailure();
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => (blob ? resolve(blob) : reject(new PngFailure())), 'image/png'));
}

/** `orders db` -> `orders-db`: a name safe for a file. */
export function fileStem(source: string): string {
  return source.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'source';
}
