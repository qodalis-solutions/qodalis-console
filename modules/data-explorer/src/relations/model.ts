/**
 * The diagram's boxes: what each one shows (header, fields, marks), how big it is and where each relation joins it. Pure,
 * apart from the text measure, which uses a canvas when the browser has one.
 */
import type { DataExplorerRelation, DataExplorerRelationObject, DataExplorerRelations } from '../api';

export type FieldsMode = 'all' | 'keys' | 'none';
export type Mark = 'PK' | 'FK' | 'UQ';

export const HEADER_HEIGHT = 30;
export const ROW_HEIGHT = 20;
export const BOX_PADDING = 10;
/** A box shows at most this many fields until it is expanded. */
export const FIELD_CAP = 12;
const MIN_WIDTH = 160;
const MAX_WIDTH = 340;
export const MARK_WIDTH = 22;
const MARK_GAP = 3;

export const FONT = '12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
export const HEADER_FONT = '600 13px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

/** The font of a box's name at a type size. */
export const headerFont = (size: number) => `600 ${size}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;

let context: CanvasRenderingContext2D | null | undefined;
const widths = new Map<string, number>();

/** The width of a text in px. A canvas measures it where there is one; elsewhere (tests) it is about the average glyph. */
export function textWidth(text: string, font: string = FONT): number {
  if (context === undefined) {
    context = null;
    try {
      if (typeof document !== 'undefined' && !/jsdom/i.test(navigator.userAgent)) context = document.createElement('canvas').getContext('2d');
    } catch {
      context = null;
    }
  }
  if (!context) return text.length * (font.startsWith('600') ? 7.4 : 6.6);
  const key = `${font}|${text}`;
  let width = widths.get(key);
  if (width === undefined) {
    context.font = font;
    width = context.measureText(text).width;
    if (widths.size > 20000) widths.clear();
    widths.set(key, width);
  }
  return width;
}

/** The text cut with an ellipsis so it fits `max` px. */
export function fit(text: string, max: number, font: string = FONT): string {
  if (textWidth(text, font) <= max) return text;
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (textWidth(`${text.slice(0, mid)}…`, font) <= max) low = mid;
    else high = mid - 1;
  }
  // Never cut inside an emoji or another pair of code units: a lone half would make the SVG's text unreadable
  let cut = text.slice(0, Math.max(1, low));
  if (/[\uD800-\uDBFF]$/.test(cut)) cut = cut.slice(0, -1);
  return `${cut}…`;
}

/** Up to this many objects a diagram shows every field; beyond it the keys only, and beyond the second limit no fields. */
export const KEYS_ONLY_ABOVE = 8;
export const NO_FIELDS_ABOVE = 60;

/** The fields a diagram of `count` objects shows until the person chooses. */
export function defaultFieldsMode(count: number): FieldsMode {
  return count > NO_FIELDS_ABOVE ? 'none' : count > KEYS_ONLY_ABOVE ? 'keys' : 'all';
}

export interface BoxField {
  name: string;
  type: string;
  marks: Mark[];
  nullable: boolean;
  /** The row's top, from the box's top. */
  top: number;
}

export interface Box {
  /** The object's name as `/objects` names it. */
  id: string;
  label: string;
  namespace?: string;
  view: boolean;
  type: string;
  width: number;
  height: number;
  fields: BoxField[];
  /** Each field row shows its type (only when every field is shown: keys only is the skeleton, names and marks). */
  showTypes: boolean;
  /** Fields beyond the cap that "+N more" opens (0: none, or already open). */
  capped: number;
  /** Fields the server left out (it keeps 60 per object). */
  notLoaded: number;
  /** All the fields the box has (for its accessible name). */
  fieldCount: number;
  expanded: boolean;
}

export interface ModelEdge {
  id: string;
  relation: DataExplorerRelation;
  from: string;
  to: string;
  /** The rows the line joins, when they are shown (else the box's header). */
  fromField?: string;
  toField?: string;
  fromY: number;
  toY: number;
  /** The foreign key's columns can be empty: the line is dashed. */
  nullable: boolean;
}

export interface DiagramModel {
  boxes: Box[];
  edges: ModelEdge[];
  byId: Map<string, Box>;
}

const isView = (type: string) => /view/i.test(type);

/** The marks of a field: the key the server says, and a foreign key some relation uses. */
function marksOf(key: string | undefined, foreign: boolean): Mark[] {
  const marks: Mark[] = [];
  if (key === 'primary') marks.push('PK');
  if (key === 'foreign' || foreign) marks.push('FK');
  if (key === 'unique') marks.push('UQ');
  return marks;
}

/** Sorts fields key first: primary, foreign, unique, then the rest in column order. */
function rank(marks: Mark[]): number {
  return marks.includes('PK') ? 0 : marks.includes('FK') ? 1 : marks.includes('UQ') ? 2 : 3;
}

/** Boxes and relation ends for an answer of `GET /relations`. `expanded` holds the ids of the boxes that show all their fields. */
export function buildModel(data: DataExplorerRelations, mode: FieldsMode, expanded: ReadonlySet<string> = new Set()): DiagramModel {
  const ids = new Set(data.objects.map(o => o.name));
  const relations = data.relations.filter(r => ids.has(r.from.object) && ids.has(r.to.object));
  const fromFields = new Map<string, Set<string>>();
  const toFields = new Map<string, Set<string>>();
  for (const r of relations) {
    for (const f of r.from.fields) (fromFields.get(r.from.object) ?? fromFields.set(r.from.object, new Set()).get(r.from.object)!).add(f);
    for (const f of r.to.fields) (toFields.get(r.to.object) ?? toFields.set(r.to.object, new Set()).get(r.to.object)!).add(f);
  }
  const boxes = data.objects.map(o => boxOf(o, mode, expanded.has(o.name), fromFields.get(o.name), toFields.get(o.name)));
  const byId = new Map(boxes.map(b => [b.id, b]));
  const rowY = (box: Box, field: string | undefined) => {
    const row = field === undefined ? undefined : box.fields.find(f => f.name === field);
    return row ? { field: row.name, y: HEADER_HEIGHT + row.top + ROW_HEIGHT / 2 } : { field: undefined, y: HEADER_HEIGHT / 2 };
  };
  const edges: ModelEdge[] = relations.map((r, i) => {
    const from = byId.get(r.from.object)!;
    const to = byId.get(r.to.object)!;
    const a = rowY(from, r.from.fields[0]);
    const b = rowY(to, r.to.fields[0]);
    const source = data.objects.find(o => o.name === r.from.object);
    const nullable = r.from.fields.some(f => source?.fields.find(x => x.name === f)?.nullable === true);
    return { id: `${i}:${r.name ?? `${r.from.object}>${r.to.object}`}`, relation: r, from: from.id, to: to.id, fromField: a.field, toField: b.field, fromY: a.y, toY: b.y, nullable };
  });
  return { boxes, edges, byId };
}

function boxOf(o: DataExplorerRelationObject, mode: FieldsMode, expanded: boolean, fk: Set<string> | undefined, referenced: Set<string> | undefined): Box {
  const decorated = o.fields.map((f, index) => {
    const marks = marksOf(f.key, fk?.has(f.name) ?? false);
    return { f, marks, index, rank: rank(marks), used: marks.length > 0 || (referenced?.has(f.name) ?? false) };
  });
  decorated.sort((a, b) => a.rank - b.rank || a.index - b.index);
  const candidates = mode === 'none' ? [] : mode === 'keys' ? decorated.filter(d => d.used) : decorated;
  const shown = expanded ? candidates : candidates.slice(0, FIELD_CAP);
  const capped = candidates.length - shown.length;
  const notLoaded = mode === 'all' ? o.moreFields ?? 0 : 0;
  const fields: BoxField[] = shown.map((d, i) => ({ name: d.f.name, type: d.f.type, marks: d.marks, nullable: d.f.nullable === true, top: i * ROW_HEIGHT }));

  const view = isView(o.type);
  const headerWidth = textWidth(o.label, HEADER_FONT) + (view ? 44 : 0) + BOX_PADDING * 2 + 6;
  let rowsWidth = 0;
  for (const f of fields) {
    const marksWidth = f.marks.length * (MARK_WIDTH + MARK_GAP);
    rowsWidth = Math.max(rowsWidth, textWidth(f.name) + 14 + (mode === 'all' ? textWidth(f.type) : 0) + marksWidth + BOX_PADDING * 2);
  }
  const width = Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, headerWidth, rowsWidth)));
  const extraRows = (capped > 0 ? 1 : 0) + (notLoaded > 0 ? 1 : 0);
  const body = fields.length + extraRows;
  const height = HEADER_HEIGHT + (body > 0 ? body * ROW_HEIGHT + 4 : 0);
  return {
    id: o.name, label: o.label, namespace: o.namespace, view, type: o.type, width, height,
    fields, showTypes: mode === 'all', capped, notLoaded, fieldCount: o.fields.length + (o.moreFields ?? 0), expanded,
  };
}

/** The room a field row gives its name and its type (the marks stay at the right). */
export function rowSpace(box: Box, field: BoxField): { name: number; type: number } {
  const room = box.width - BOX_PADDING * 2 - field.marks.length * (MARK_WIDTH + MARK_GAP);
  const typeWidth = box.showTypes ? Math.min(textWidth(field.type), room * 0.45) : 0;
  return { name: Math.max(30, room - typeWidth - 12), type: typeWidth };
}

/** The tooltip lines of a relation: the constraint, the fields it joins and its rules. */
export function relationEnds(r: DataExplorerRelation, label: (object: string) => string): { from: string; to: string } {
  return { from: `${label(r.from.object)} (${r.from.fields.join(', ')})`, to: `${label(r.to.object)} (${r.to.fields.join(', ')})` };
}
