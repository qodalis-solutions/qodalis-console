/**
 * Completion for YAML documents from a JSON Schema, so a new key or step type on the server shows up in the editor
 * without a client change. Understood: `properties`, `items`, `$ref` (`#/definitions/…`, `#/$defs/…`), `oneOf` and
 * `anyOf` (the branch is chosen by a sibling key whose property has a `const`, such as `type: if` in a list item),
 * `enum`, `const`, `examples`, `default`, `title` and `description`. Pure functions: the editor passes the text.
 */

export interface SchemaNode {
  $ref?: string;
  type?: string;
  title?: string;
  description?: string;
  properties?: Record<string, SchemaNode>;
  items?: SchemaNode;
  oneOf?: SchemaNode[];
  anyOf?: SchemaNode[];
  enum?: readonly unknown[];
  const?: unknown;
  examples?: readonly unknown[];
  default?: unknown;
  definitions?: Record<string, SchemaNode>;
  $defs?: Record<string, SchemaNode>;
  /** Set on a merged discriminator: the title and description of the branch each value belongs to. */
  details?: Record<string, { title?: string; description?: string }>;
}

export interface Suggestion {
  label: string;
  /** What goes in: "key: " for a key, the value itself otherwise. */
  apply: string;
  kind: 'key' | 'value';
  /** Short text beside the label (the title). */
  detail?: string;
  /** The description, shown beside the list. */
  info?: string;
}

/** Where the cursor is: the keys above it, and whether it is on a key, on a key's value, or on a list item. */
export interface YamlSpot {
  path: string[];
  at: 'key' | 'value' | 'item';
  /** The value's key when `at` is 'value'. */
  key?: string;
  /** What is typed so far. */
  prefix: string;
  /** The column of the keys of the mapping the cursor is in (after the dash for a list item). */
  column: number;
  /** For each key of `path`, the column of the mapping that holds that key. */
  columns: number[];
}

const keyLine = /^(\s*)(-\s+)?([A-Za-z_][\w.-]*)\s*:(.*)$/;
const blockScalarHeader = /:\s*[|>][+-]?\d*\s*(#.*)?$/;

function indentOf(line: string): { indent: number; item: boolean } {
  const match = /^(\s*)(-\s+)?/.exec(line)!;
  return { indent: match[0].length, item: !!match[2] };
}

const skippable = (line: string) => !line.trim() || line.trimStart().startsWith('#');

/** Finds the spot from the text before the cursor. Flow collections ({...}, [...]) and quoted text are not looked into. */
export function yamlSpot(before: string): YamlSpot | null {
  const lines = before.split('\n');
  const current = lines.pop() ?? '';
  if (current.trimStart().startsWith('#')) return null;

  let spot: Pick<YamlSpot, 'at' | 'key' | 'prefix'>;
  let indent: number;
  const key = keyLine.exec(current);
  if (key) {
    const value = key[4]!.trimStart();
    if (/^[{['"|>&*!]/.test(value)) return null;
    spot = { at: 'value', key: key[3], prefix: value };
    indent = key[1]!.length + (key[2]?.length ?? 0);
  } else {
    const item = /^(\s*)-\s+([\w.-]*)$/.exec(current);
    const bare = /^(\s*)([\w.-]*)$/.exec(current);
    if (item) {
      spot = { at: 'item', prefix: item[2]! };
      indent = item[1]!.length + 2;
    } else if (bare) {
      spot = { at: 'key', prefix: bare[2]! };
      indent = bare[1]!.length;
    } else {
      return null;
    }
    // Lines of a block scalar ("key: |") are text, not keys
    const own = /^\s*/.exec(current)![0].length;
    for (let i = lines.length - 1; i >= 0 && own > 0; i--) {
      const line = lines[i]!;
      if (skippable(line)) continue;
      if (/^\s*/.exec(line)![0].length < own) {
        if (blockScalarHeader.test(line)) return null;
        break;
      }
    }
  }

  const path: string[] = [];
  const columns: number[] = [];
  let limit = indent;
  // A list item's own keys sit right of the dash: they belong to the item, not to a parent at the dash's column.
  let inclusive = spot.at === 'item';
  for (let i = lines.length - 1; i >= 0 && (limit > 0 || inclusive); i--) {
    const line = lines[i]!;
    if (skippable(line)) continue;
    const parent = keyLine.exec(line);
    const { indent: own, item } = indentOf(line);
    const keyColumn = parent ? parent[1]!.length + (parent[2]?.length ?? 0) : own;
    if (parent && (keyColumn < limit || (inclusive && keyColumn <= limit && !item))) {
      if (parent[4]!.trim() === '') {
        path.unshift(parent[3]!);
        columns.unshift(keyColumn);
      }
      limit = parent[1]!.length;
      inclusive = false;
      // "- alias: x": the dash starts an item; nothing above belongs to it.
      if (item) break;
    }
  }

  if (spot.at === 'item' && path.length === 0) spot = { at: 'key', prefix: spot.prefix };
  return { ...spot, path, column: indent, columns };
}

const unquote = (text: string) => text.trim().replace(/\s+#.*$/, '').replace(/^(["'])(.*)\1$/, '$2');

/**
 * The plain `key: value` pairs of the mapping whose keys sit at `column` around the cursor (the list item it is in,
 * or the block under a key), read from the whole text; the cursor's own line is left out.
 */
export function mappingValues(before: string, after: string, column: number): Record<string, string> {
  const above = before.split('\n');
  // A dash on the cursor's line starts a new item: nothing above is part of it
  if (/^\s*-\s/.test(above.pop() ?? '')) above.length = 0;
  const below = after.split('\n').slice(1);
  const out: Record<string, string> = {};
  const take = (line: string): boolean => {
    const match = keyLine.exec(line);
    if (!match) return false;
    const at = match[1]!.length + (match[2]?.length ?? 0);
    const value = match[4]!.trim();
    if (at === column && value !== '' && !/^[|>{[]/.test(value) && !(match[3]! in out)) out[match[3]!] = unquote(value);
    return at === column && !!match[2];
  };
  for (let i = above.length - 1; i >= 0; i--) {
    const line = above[i]!;
    if (skippable(line)) continue;
    if (take(line)) break;
    if (/^\s*/.exec(line)![0].length < column) break;
  }
  for (const line of below) {
    if (skippable(line)) continue;
    if (/^\s*/.exec(line)![0].length < column) break;
    take(line);
  }
  return out;
}

// --- Schema ---

function resolve(root: SchemaNode, node: SchemaNode | undefined, depth = 0): SchemaNode | undefined {
  if (!node || depth > 20) return undefined;
  const ref = node.$ref;
  if (ref) {
    const found = ref.startsWith('#/definitions/') ? root.definitions?.[ref.slice(14)] : ref.startsWith('#/$defs/') ? root.$defs?.[ref.slice(8)] : undefined;
    return resolve(root, found, depth + 1);
  }
  return node;
}

const constOf = (node: SchemaNode): unknown => (node.const !== undefined ? node.const : node.enum?.length === 1 ? node.enum[0] : undefined);

/** A branch whose `const` properties agree with the mapping, and none disagree. */
function matches(root: SchemaNode, branch: SchemaNode, mapping: Record<string, string>): boolean {
  let agreed = false;
  for (const [name, raw] of Object.entries(propertiesOf(root, branch, mapping))) {
    const wanted = constOf(resolve(root, raw) ?? raw);
    if (wanted === undefined || mapping[name] === undefined) continue;
    if (String(wanted) !== mapping[name]) return false;
    agreed = true;
  }
  return agreed;
}

function merge(root: SchemaNode, nodes: SchemaNode[]): SchemaNode {
  if (nodes.length === 1) return nodes[0]!;
  const resolved = nodes.map(n => resolve(root, n) ?? n);
  // The same key in several branches with fixed values (a `type` discriminator): all of them are offered
  if (resolved.every(n => constOf(n) !== undefined || n.enum)) {
    const details: NonNullable<SchemaNode['details']> = {};
    const values: unknown[] = [];
    for (const n of resolved) {
      for (const v of n.enum ?? [constOf(n)]) {
        if (!values.includes(v)) values.push(v);
        details[String(v)] = { title: n.title, description: n.description };
      }
    }
    return { enum: values, details };
  }
  return resolved[0]!;
}

/** The properties of an object node, including those of the `oneOf`/`anyOf` branch the mapping selects (all branches when none does). */
export function propertiesOf(root: SchemaNode, node: SchemaNode | undefined, mapping: Record<string, string> = {}): Record<string, SchemaNode> {
  const resolved = resolve(root, node);
  if (!resolved) return {};
  const gathered = new Map<string, SchemaNode[]>();
  const add = (props: Record<string, SchemaNode>, branch?: SchemaNode) => {
    for (const [name, prop] of Object.entries(props)) {
      // The branch's title and description describe its discriminator value
      const withBranch = branch && constOf(resolve(root, prop) ?? prop) !== undefined
        ? { ...(resolve(root, prop) ?? prop), title: branch.title, description: branch.description }
        : prop;
      gathered.set(name, [...(gathered.get(name) ?? []), withBranch]);
    }
  };
  add(resolved.properties ?? {});
  const branches = (resolved.oneOf ?? resolved.anyOf ?? []).map(b => resolve(root, b)).filter((b): b is SchemaNode => !!b);
  if (branches.length > 0) {
    const chosen = branches.filter(b => matches(root, b, mapping));
    for (const branch of chosen.length > 0 ? chosen : branches) add(propertiesOf(root, branch, mapping), chosen.length > 0 ? undefined : branch);
  }
  return Object.fromEntries([...gathered].map(([name, nodes]) => [name, merge(root, nodes)]));
}

/** The node an array's items are described by; any other node as it is. */
function itemsOrSelf(root: SchemaNode, node: SchemaNode | undefined): SchemaNode | undefined {
  const resolved = resolve(root, node);
  return resolved?.type === 'array' || resolved?.items ? resolve(root, resolved.items) : resolved;
}

function values(node: SchemaNode | undefined): Suggestion[] {
  if (!node) return [];
  const fixed = node.enum ?? (node.const !== undefined ? [node.const] : undefined) ?? node.examples ?? (node.type === 'boolean' ? [true, false] : undefined);
  const all = fixed && fixed.length > 0 ? fixed : node.default !== undefined && typeof node.default !== 'object' ? [node.default] : [];
  return all.map(v => {
    const own = node.details?.[String(v)];
    return { label: String(v), apply: String(v), kind: 'value' as const, detail: own ? own.title : node.title, info: own ? own.description : node.description };
  });
}

/** What fits at the spot; keys already written in the same mapping are left out through `taken`. */
export function suggestions(schema: SchemaNode, spot: YamlSpot, taken: string[] = [], mappings: (column: number) => Record<string, string> = () => ({})): Suggestion[] {
  let node: SchemaNode | undefined = resolve(schema, schema);
  for (let i = 0; i < spot.path.length; i++) {
    const props = propertiesOf(schema, node, mappings(spot.columns[i]!));
    node = itemsOrSelf(schema, props[spot.path[i]!]);
  }
  const props = propertiesOf(schema, node, mappings(spot.column));
  let found: Suggestion[];
  if (spot.at === 'key' || (spot.at === 'item' && Object.keys(props).length > 0)) {
    found = Object.entries(props)
      .filter(([name]) => !taken.includes(name))
      .map(([name, prop]) => {
        const p = resolve(schema, prop);
        return { label: name, apply: `${name}: `, kind: 'key' as const, detail: p?.title, info: p?.description };
      });
  } else if (spot.at === 'value') {
    const prop = resolve(schema, props[spot.key!]);
    found = prop?.type === 'array' || prop?.items ? [] : values(prop);
  } else {
    found = values(node);
  }
  return found.filter(s => s.label.startsWith(spot.prefix) && s.label !== spot.prefix);
}

/** The keys already in the mapping around the cursor, so they aren't suggested twice. */
export function takenKeys(before: string, after: string): string[] {
  const above = before.split('\n');
  const current = above.pop() ?? '';
  const column = indentOf(current).indent;
  const leading = (line: string) => /^\s*/.exec(line)![0].length;
  const taken: string[] = [];

  // A dash on the cursor's line starts a new mapping: nothing above is part of it.
  if (!indentOf(current).item) {
    for (const line of above.reverse()) {
      if (skippable(line)) continue;
      const match = keyLine.exec(line);
      if (match && indentOf(line).indent === column) {
        taken.push(match[3]!);
        if (match[2]) break;
      } else if (leading(line) < column) {
        break;
      }
    }
  }

  for (const line of after.split('\n').slice(1)) {
    if (skippable(line)) continue;
    const match = keyLine.exec(line);
    if (leading(line) < column || match?.[2]) break;
    if (match && indentOf(line).indent === column) taken.push(match[3]!);
  }
  return taken;
}

/** One call for the editor: the suggestions at the cursor (`before` and `after` are the text on either side of it). */
export function completeAt(schema: SchemaNode, before: string, after: string): { prefix: string; suggestions: Suggestion[] } | null {
  const spot = yamlSpot(before);
  if (!spot) return null;
  const taken = spot.at === 'key' ? takenKeys(before, after) : [];
  const found = suggestions(schema, spot, taken, column => mappingValues(before, after, column));
  return found.length === 0 ? null : { prefix: spot.prefix, suggestions: found };
}
