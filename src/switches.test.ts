import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/** Source files (not tests) of the Console, the kit and the modules. */
function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (name === 'node_modules' || name === 'dist') continue;
    if (statSync(path).isDirectory()) sources(path, out);
    else if (/\.tsx$/.test(name) && !/\.test\./.test(name)) out.push(path);
  }
  return out;
}

/**
 * A setting that reads as a state in a settings form is a `Switch`; an option of an action or dialog, one item of several, a
 * filter and a cell of a dense grid is a `Checkbox` (both of the kit's form folder). Raw checkbox inputs are left only for table
 * row selection (it needs the indeterminate state), in these files.
 */
const CHECKBOXES: Record<string, string> = {
  'kit/src/form/Checkbox.tsx': 'the shared Checkbox itself',
  'src/pages/secrets/vault/TransferDialogs.tsx': 'the rows an import or restore takes',
  'src/pages/events/DeliveryTab.tsx': 'selecting table rows',
  'modules/content/src/ui.tsx': 'SelectCheckbox: selecting table rows',
  'modules/site/src/ui.tsx': 'SelectCheckbox: selecting table rows',
  'modules/messaging/src/ui.tsx': 'SelectCheckbox: selecting table rows',
  'modules/reports/src/ui.tsx': 'SelectCheckbox: selecting table rows',
  'modules/docker/src/ui.tsx': 'SelectCheckbox: selecting table rows',
  'modules/filesystem/src/ui.tsx': 'SelectCheckbox: selecting table rows',
  'modules/tasks/src/ListTab.tsx': 'selecting table rows',
};

describe('on/off values', () => {
  it('go through the shared Switch and Checkbox: a raw checkbox input is left only for table row selection', () => {
    const root = process.cwd();
    const found: string[] = [];
    for (const dir of ['src', 'kit/src', ...readdirSync(join(root, 'modules')).filter(m => statSync(join(root, 'modules', m)).isDirectory()).map(m => `modules/${m}/src`)]) {
      for (const file of sources(join(root, dir))) {
        if (/type="checkbox"/.test(readFileSync(file, 'utf8'))) found.push(relative(root, file).split(sep).join('/'));
      }
    }
    expect(found.sort()).toEqual(Object.keys(CHECKBOXES).sort());
  });

  it('are not hand-made switches: only the Switch itself sets role="switch"', () => {
    const root = process.cwd();
    const found: string[] = [];
    for (const dir of ['src', 'kit/src', ...readdirSync(join(root, 'modules')).filter(m => statSync(join(root, 'modules', m)).isDirectory()).map(m => `modules/${m}/src`)]) {
      for (const file of sources(join(root, dir))) {
        if (/role="switch"/.test(readFileSync(file, 'utf8').replace(/\/\*\*.*?\*\//gs, ''))) found.push(relative(root, file).split(sep).join('/'));
      }
    }
    expect(found).toEqual(['kit/src/form/Switch.tsx']);
  });
});
