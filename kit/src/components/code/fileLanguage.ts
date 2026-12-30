/** The languages the editor loads on demand (each its own chunk, fetched when a file of that language opens). */
export type LoadedLanguage = 'markdown' | 'html' | 'css' | 'javascript' | 'typescript' | 'xml' | 'python' | 'shell';

const LOADED: readonly string[] = ['markdown', 'html', 'css', 'javascript', 'typescript', 'xml', 'python', 'shell'];

export function isLoadedLanguage(language: string): language is LoadedLanguage {
  return LOADED.includes(language);
}

/** The editor language of a file name (the extension, or a well-known name) and, failing that, its mime type; `text` when unknown. */
export function languageForFile(name: string, mime?: string): 'json' | 'yaml' | 'sql' | 'text' | LoadedLanguage {
  const lower = name.toLowerCase();
  const base = lower.slice(lower.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  const ext = dot > 0 ? base.slice(dot + 1) : dot === 0 ? base.slice(1) : '';
  switch (ext) {
    case 'json': case 'jsonc': case 'webmanifest': case 'map': return 'json';
    case 'yml': case 'yaml': return 'yaml';
    case 'sql': return 'sql';
    case 'md': case 'markdown': case 'mdx': return 'markdown';
    case 'html': case 'htm': case 'xhtml': return 'html';
    case 'css': case 'scss': case 'less': return 'css';
    case 'js': case 'mjs': case 'cjs': case 'jsx': return 'javascript';
    case 'ts': case 'mts': case 'cts': case 'tsx': return 'typescript';
    case 'xml': case 'svg': case 'xsd': case 'xsl': case 'xslt': case 'csproj': case 'props': case 'targets': case 'rss': case 'atom': return 'xml';
    case 'py': case 'pyw': return 'python';
    case 'sh': case 'bash': case 'zsh': case 'env': return 'shell';
    default: break;
  }
  if (['dockerfile', 'makefile'].includes(base)) return 'shell';
  const type = (mime ?? '').toLowerCase();
  if (type.includes('json')) return 'json';
  if (type.includes('yaml')) return 'yaml';
  if (type.includes('markdown')) return 'markdown';
  if (type.includes('html')) return 'html';
  if (type.includes('css')) return 'css';
  if (type.includes('javascript')) return 'javascript';
  if (type.includes('typescript')) return 'typescript';
  if (type.includes('xml')) return 'xml';
  if (type.includes('python')) return 'python';
  if (type.includes('shellscript') || type.includes('x-sh')) return 'shell';
  return 'text';
}
