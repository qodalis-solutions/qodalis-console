import { readdir, readFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { transformWithEsbuild, type Plugin } from 'vite';
import { LOCALES } from '../kit/src/i18n/locales';

/**
 * Production build only: English stays in the entry chunk and every other language becomes ONE chunk (all the Console's
 * namespaces plus the kit's own catalogs in that language), loaded with a dynamic import when the reader needs it.
 *
 * The files are written as before, one `defineMessages({ en, es, … })` per namespace. This plugin reads each such file
 * and rewrites its calls to `registerMessages(id, defineMessages({ en }))`; the other languages' tables move, as source
 * text, into `virtual:qd-messages-<lang>`, which hands them back with `addLanguage` (see `src/i18n/messageRegistry.ts`).
 * `src/i18n/languageLoaders.ts` is replaced by one `import()` per language. A language table must be a plain literal:
 * the plugin refuses a file whose table refers to a variable, so a shared constant cannot silently break a language.
 */

const REGISTRY = 'virtual:qd-message-registry';
const LANGUAGE = 'virtual:qd-messages-';
const OTHER_LANGUAGES: string[] = LOCALES.map(l => l.code).filter(code => code !== 'en');

/** The catalogs that are split: the Console's namespaces and the kit's four (paths from the project root, with `/`). */
export function isMessageFile(relativePath: string): boolean {
  const path = relativePath.split(sep).join('/');
  if (/^src\/i18n\/messages\/[^/]+\.ts$/.test(path)) return !path.endsWith('.test.ts') && !path.endsWith('/index.ts');
  return /^kit\/src\/(i18n|identity|files|connections)\/messages\.ts$/.test(path);
}

interface Node {
  type: string;
  start: number;
  end: number;
  [key: string]: unknown;
}

export interface Split {
  /** The file with English only, each `defineMessages` call registered. */
  code: string;
  /** Per language: registration id -> source of that language's table. */
  tables: Record<string, Record<string, string>>;
}

type Parse = (code: string) => unknown;

const isNode = (value: unknown): value is Node => typeof value === 'object' && value !== null && typeof (value as Node).type === 'string';

function children(node: Node): Node[] {
  const found: Node[] = [];
  for (const [key, value] of Object.entries(node)) {
    if (key === 'type' || key === 'start' || key === 'end') continue;
    if (Array.isArray(value)) found.push(...value.filter(isNode));
    else if (isNode(value)) found.push(value);
  }
  return found;
}

function keyName(property: Node): string | undefined {
  if (property.type !== 'Property' || property.computed || property.kind !== 'init') return undefined;
  const key = property.key as Node;
  if (key.type === 'Identifier') return key.name as string;
  if (key.type === 'Literal' && typeof key.value === 'string') return key.value;
  return undefined;
}

/** A table moved to another chunk must not depend on anything of its file: no variable, call or function inside it. */
function assertLiteral(node: Node, file: string, language: string): void {
  const bad = (what: string) => {
    throw new Error(`[qd-messages] ${file}: the ${language} table contains ${what}; a language's messages must be plain literals so they can move to their own chunk.`);
  };
  const visit = (n: Node) => {
    switch (n.type) {
      case 'ObjectExpression':
      case 'ArrayExpression':
      case 'Literal':
      case 'TemplateElement':
        break;
      case 'Property':
        if (n.computed || n.kind !== 'init' || n.method) bad('a computed key or method');
        break;
      case 'TemplateLiteral':
        if ((n.expressions as Node[]).length > 0) bad('a template with expressions');
        break;
      default:
        bad(`a ${n.type}`);
    }
    for (const child of children(n)) {
      // Property keys are names, not references
      if (n.type === 'Property' && child === n.key) continue;
      visit(child);
    }
  };
  visit(node);
}

/** Splits the JavaScript of one catalog file (already compiled from TypeScript). */
export function splitMessages(js: string, file: string, parse: Parse): Split {
  const ast = parse(js) as Node;
  const calls: Node[] = [];
  const find = (node: Node) => {
    if (node.type === 'CallExpression' && (node.callee as Node).type === 'Identifier' && (node.callee as Node).name === 'defineMessages') {
      calls.push(node);
      return;
    }
    children(node).forEach(find);
  };
  find(ast);
  // A table may be a top-level `const ru = { … }` that `defineMessages` names (`{ en, ru }`): the literal moves, the const stays
  // (unused, it is dropped from the entry chunk)
  const constants = new Map<string, Node>();
  for (const statement of ast.body as Node[]) {
    const declaration = statement.type === 'ExportNamedDeclaration' ? (statement.declaration as Node | null) : statement;
    if (declaration?.type !== 'VariableDeclaration' || declaration.kind !== 'const') continue;
    for (const item of declaration.declarations as Node[]) {
      if ((item.id as Node).type === 'Identifier' && item.init) constants.set((item.id as Node).name as string, item.init as Node);
    }
  }
  const resolve = (value: Node): Node => (value.type === 'Identifier' && constants.has(value.name as string) ? constants.get(value.name as string)! : value);
  const tables: Split['tables'] = {};
  if (calls.length === 0) return { code: js, tables };

  let out = '';
  let cursor = 0;
  calls.forEach((call, index) => {
    const argument = (call.arguments as Node[])[0];
    if (!argument || argument.type !== 'ObjectExpression') throw new Error(`[qd-messages] ${file}: defineMessages needs an object literal of languages`);
    const id = `${file}#${index}`;
    let english: Node | undefined;
    for (const property of argument.properties as Node[]) {
      const name = keyName(property);
      if (name === 'en') english = property;
      else if (name && OTHER_LANGUAGES.includes(name)) {
        const value = resolve(property.value as Node);
        assertLiteral(value, file, name);
        (tables[name] ??= {})[id] = js.slice(value.start, value.end);
      } else throw new Error(`[qd-messages] ${file}: defineMessages holds something that is not a language (${name ?? property.type})`);
    }
    if (!english) throw new Error(`[qd-messages] ${file}: defineMessages without English`);
    out += js.slice(cursor, call.start);
    const englishValue = english.value as Node;
    out += `__qdRegisterMessages(${JSON.stringify(id)}, defineMessages({ en: ${js.slice(englishValue.start, englishValue.end)} }))`;
    cursor = call.end;
  });
  out += js.slice(cursor);
  return { code: `import { registerMessages as __qdRegisterMessages } from '${REGISTRY}';\n${out}`, tables };
}

export function languageModule(language: string, tables: Record<string, string>): string {
  const body = Object.entries(tables)
    .map(([id, table]) => `${JSON.stringify(id)}: ${table}`)
    .join(',\n');
  return `import { addLanguage } from '${REGISTRY}';\naddLanguage(${JSON.stringify(language)}, {\n${body}\n});\n`;
}

export function loadersModule(): string {
  const lines = OTHER_LANGUAGES.map(code => `  ${code}: () => import('${LANGUAGE}${code}'),`);
  return `export const languageLoaders = {\n${lines.join('\n')}\n};\n`;
}

export function messagesPlugin(): Plugin {
  let root = process.cwd();
  const registryFile = () => resolve(root, 'src/i18n/messageRegistry.ts');
  const loadersFile = () => resolve(root, 'src/i18n/languageLoaders.ts');
  const splits = new Map<string, Promise<Split>>();

  const split = (file: string, source: string, parse: Parse): Promise<Split> => {
    let found = splits.get(file);
    if (!found) {
      found = transformWithEsbuild(source, file, { loader: 'ts', charset: 'utf8', target: 'esnext' }).then(result =>
        splitMessages(result.code, relative(root, file).split(sep).join('/'), parse),
      );
      splits.set(file, found);
    }
    return found;
  };

  const messageFiles = async (): Promise<string[]> => {
    const dir = join(root, 'src/i18n/messages');
    const own = (await readdir(dir)).map(name => join(dir, name));
    const kit = ['i18n', 'identity', 'files', 'connections'].map(name => join(root, 'kit/src', name, 'messages.ts'));
    return [...own, ...kit].filter(file => isMessageFile(relative(root, file)));
  };

  return {
    name: 'qd-messages',
    apply: 'build',
    enforce: 'pre',
    configResolved(config) {
      root = config.root;
    },
    resolveId(id) {
      if (id === REGISTRY) return registryFile();
      if (id.startsWith(LANGUAGE)) return `\0${id}`;
      return null;
    },
    async load(id) {
      if (id === loadersFile()) return loadersModule();
      if (!id.startsWith(`\0${LANGUAGE}`)) return null;
      const language = id.slice(`\0${LANGUAGE}`.length);
      const merged: Record<string, string> = {};
      for (const file of await messageFiles()) {
        const { tables } = await split(file, await readFile(file, 'utf8'), code => this.parse(code));
        Object.assign(merged, tables[language]);
      }
      return languageModule(language, merged);
    },
    async transform(code, id) {
      const file = id.split('?')[0];
      if (!isMessageFile(relative(root, file))) return null;
      const result = await split(file, code, source => this.parse(source));
      return result.code.includes('__qdRegisterMessages') ? { code: result.code, map: null } : null;
    },
  };
}
