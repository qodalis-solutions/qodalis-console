import type { Extension } from '@codemirror/state';
import type { LoadedLanguage } from './fileLanguage';

const loaded = new Map<LoadedLanguage, Promise<Extension>>();

/** The CodeMirror extension of a language, fetched on first use (a failed fetch is not kept, the file then shows as plain text). */
export function loadLanguage(language: LoadedLanguage): Promise<Extension> {
  let found = loaded.get(language);
  if (!found) {
    found = importLanguage(language);
    loaded.set(language, found);
    found.catch(() => loaded.delete(language));
  }
  return found;
}

async function importLanguage(language: LoadedLanguage): Promise<Extension> {
  switch (language) {
    case 'markdown': return (await import('@codemirror/lang-markdown')).markdown();
    case 'html': return (await import('@codemirror/lang-html')).html();
    case 'css': return (await import('@codemirror/lang-css')).css();
    case 'javascript': return (await import('@codemirror/lang-javascript')).javascript({ jsx: true });
    case 'typescript': return (await import('@codemirror/lang-javascript')).javascript({ jsx: true, typescript: true });
    case 'xml': return (await import('@codemirror/lang-xml')).xml();
    case 'python': return (await import('@codemirror/lang-python')).python();
    case 'shell': {
      const [{ StreamLanguage }, { shell }] = await Promise.all([import('@codemirror/language'), import('@codemirror/legacy-modes/mode/shell')]);
      return StreamLanguage.define(shell);
    }
  }
}
