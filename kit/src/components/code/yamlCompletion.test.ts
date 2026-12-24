import { describe, expect, it } from 'vitest';
import { FLOW_SCHEMA } from './flowSchema.fixture';
import { completeAt, mappingValues, suggestions, takenKeys, yamlSpot } from './yamlCompletion';

/** The suggestions at the `|` in `marked`. */
function at(marked: string) {
  const i = marked.indexOf('|');
  return completeAt(FLOW_SCHEMA, marked.slice(0, i), marked.slice(i + 1));
}
const labels = (marked: string) => at(marked)?.suggestions.map(s => s.label) ?? null;

describe('yamlSpot', () => {
  it.each([
    ['', { at: 'key', path: [], prefix: '' }],
    ['name: x\ntri', { at: 'key', path: [], prefix: 'tri' }],
    ['name: x\ntrigger:\n  ', { at: 'key', path: ['trigger'], prefix: '' }],
    ['trigger:\n  cron: x\n  type: s', { at: 'value', key: 'type', path: ['trigger'], prefix: 's' }],
    ['steps:\n  - ', { at: 'item', path: ['steps'], prefix: '' }],
    ['steps:\n- ty', { at: 'item', path: ['steps'], prefix: 'ty' }],
    ['steps:\n  - type: if\n    con', { at: 'key', path: ['steps'], prefix: 'con', column: 4, columns: [0] }],
    ['steps:\n  - type: if\n  - ', { at: 'item', path: ['steps'], prefix: '' }],
    ['steps:\n  - type: if\n    ', { at: 'key', path: ['steps'], prefix: '', column: 4 }],
    ['- name: x\n  ', { at: 'key', path: [], prefix: '' }],
    ['trigger:\n  cron: x\nna', { at: 'key', path: [], prefix: 'na' }],
  ])('finds the spot in %j', (before, spot) => {
    expect(yamlSpot(before)).toMatchObject(spot);
  });

  it('finds nothing in comments, quoted text, flow collections and block scalars', () => {
    expect(yamlSpot('# tr')).toBeNull();
    expect(yamlSpot('name: "ab')).toBeNull();
    expect(yamlSpot("name: 'ab")).toBeNull();
    expect(yamlSpot('trigger: { ty')).toBeNull();
    expect(yamlSpot('steps:\n  - type: if\n    condition: |\n      ab')).toBeNull();
    expect(yamlSpot('steps:\n  - type: if\n    condition: >-\n      ab')).toBeNull();
  });

  it('knows the columns of every level', () => {
    expect(yamlSpot('steps:\n  - type: if\n    config:\n      ')).toMatchObject({ path: ['steps', 'config'], columns: [0, 4], column: 6 });
  });
});

describe('completion from a flow-shaped schema', () => {
  it('offers the top-level keys on an empty line, and not those already taken', () => {
    expect(labels('|')).toEqual(['name', 'enabled', 'trigger', 'steps']);
    expect(labels('name: x\n|')).toEqual(['enabled', 'trigger', 'steps']);
    expect(labels('steps: []\nname: x\n|\nenabled: true')).toEqual(['trigger']);
    expect(labels('name: x\ntr|')).toEqual(['trigger']);
  });

  it('offers a cursor on an empty line at each indent level', () => {
    expect(labels('trigger:\n  |')).toEqual(['type', 'event', 'cron']);
    expect(labels('trigger:\n  cron: 0 9 * * *\n  |')).toEqual(['type', 'event']);
    expect(labels('steps:\n  - type: if\n    |')).toEqual(['id', 'condition', 'then']);
    // back at the top level after the list
    expect(labels('steps:\n  - type: if\n|')).toEqual(['name', 'enabled', 'trigger']);
  });

  it('applies a key with its colon and gives the title and description as detail', () => {
    const found = at('na|')!.suggestions[0];
    expect(found).toMatchObject({ label: 'name', apply: 'name: ', kind: 'key', detail: 'Name', info: 'The flow’s name' });
  });

  it('offers enum values for the key under the cursor, and booleans', () => {
    expect(labels('trigger:\n  type: |')).toEqual(['manual', 'event', 'schedule']);
    expect(labels('trigger:\n  type: e|')).toEqual(['event']);
    expect(labels('enabled: |')).toEqual(['true', 'false']);
    const manual = at('trigger:\n  type: |')!.suggestions[0];
    expect(manual).toMatchObject({ kind: 'value', apply: 'manual', detail: 'Trigger type' });
  });

  it('offers nothing inside a string value, a quote, a comment or a block scalar', () => {
    expect(at('name: some te|')).toBeNull();
    expect(at('name: "so|')).toBeNull();
    expect(at('name: x # no|')).toBeNull();
    expect(at('# no|')).toBeNull();
    expect(at('steps:\n  - type: if\n    condition: |\n      ab|')).toBeNull();
    expect(labels('trigger:\n  event: |')).toBeNull();
  });

  describe('steps, a list of oneOf by the type constant', () => {
    it('offers every key of every branch on a new item, with the types as one key', () => {
      expect(labels('steps:\n  - |')).toEqual(['id', 'type', 'condition', 'then', 'url', 'method']);
    });

    it('offers the step types, each with its title and description', () => {
      const types = at('steps:\n  - type: |')!.suggestions;
      expect(types.map(s => s.label)).toEqual(['if', 'action.http']);
      expect(types[0]).toMatchObject({ detail: 'If', info: 'Branch on a condition' });
      expect(types[1]).toMatchObject({ detail: 'HTTP request', info: 'Call a web address' });
      expect(labels('steps:\n  - type: a|')).toEqual(['action.http']);
    });

    it('offers the keys of the chosen type only, and not the ones taken', () => {
      expect(labels('steps:\n  - type: if\n    |')).toEqual(['id', 'condition', 'then']);
      expect(labels('steps:\n  - type: action.http\n    |')).toEqual(['id', 'url', 'method']);
      expect(labels('steps:\n  - type: if\n    condition: x\n    |')).toEqual(['id', 'then']);
      expect(labels('steps:\n  - id: a\n    type: action.http\n    u|')).toEqual(['url']);
    });

    it('finds the type below the cursor too', () => {
      expect(labels('steps:\n  - id: a\n    |\n    type: if')).toEqual(['condition', 'then']);
    });

    it('offers enum values of the chosen branch', () => {
      expect(labels('steps:\n  - type: action.http\n    method: |')).toEqual(['GET', 'POST']);
    });

    it('does not take the type of the previous item', () => {
      expect(labels('steps:\n  - type: if\n    then: a\n  - |')).toEqual(['id', 'type', 'condition', 'then', 'url', 'method']);
      expect(labels('steps:\n  - type: if\n  - type: action.http\n    |')).toEqual(['id', 'url', 'method']);
      expect(labels('steps:\n  - type: if\n    condition: a\n  - id: b\n    |')).toEqual(['type', 'condition', 'then', 'url', 'method']);
    });

    it('offers every key when the type is not one the schema knows', () => {
      expect(labels('steps:\n  - type: nope\n    |')).toEqual(['id', 'condition', 'then', 'url', 'method']);
    });

    it('reads a quoted type', () => {
      expect(labels('steps:\n  - type: "if"\n    |')).toEqual(['id', 'condition', 'then']);
    });
  });

  it('suggests nothing for a schema without the path', () => {
    expect(suggestions({ type: 'object' }, yamlSpot('a:\n  ')!)).toEqual([]);
    expect(suggestions({ $ref: '#/definitions/missing' }, yamlSpot('')!)).toEqual([]);
  });

  it('follows $defs and a cyclic $ref without looping', () => {
    const cyclic = { $ref: '#/$defs/a', $defs: { a: { $ref: '#/$defs/a' } } };
    expect(suggestions(cyclic, yamlSpot('')!)).toEqual([]);
    const defs = { properties: { x: { $ref: '#/$defs/x' } }, $defs: { x: { enum: ['one'] } } };
    expect(suggestions(defs, yamlSpot('x: ')!).map(s => s.label)).toEqual(['one']);
  });
});

describe('takenKeys', () => {
  it('knows the keys already in the mapping', () => {
    expect(takenKeys('name: x\ntrigger:\n  cron: a\n', '\nsteps: []')).toEqual(['trigger', 'name', 'steps']);
    expect(takenKeys('trigger:\n  cron: a\n  ', '\n  event: b\nsteps: []')).toEqual(['cron', 'event']);
    expect(takenKeys('- name: a\n  trigger: {}\n- ', '')).toEqual([]);
    expect(takenKeys('- name: a\n  ', '\n- name: b')).toEqual(['name']);
  });
});

describe('mappingValues', () => {
  it('reads the plain values of the mapping at a column, unquoted and without comments', () => {
    expect(mappingValues('steps:\n  - type: "if"\n    id: a # first\n    ', '\n    then: next', 4)).toEqual({ type: 'if', id: 'a', then: 'next' });
  });

  it('stays inside one list item', () => {
    expect(mappingValues('steps:\n  - id: a\n    type: if\n  - ', '', 4)).toEqual({});
    expect(mappingValues('steps:\n  - id: a\n  - id: b\n    ', '\n  - id: c', 4)).toEqual({ id: 'b' });
  });

  it('skips nested and block values', () => {
    expect(mappingValues('a:\n  b:\n    c: 1\n  d: |\n    text\n  e: 2\n  ', '', 2)).toEqual({ e: '2' });
  });
});
