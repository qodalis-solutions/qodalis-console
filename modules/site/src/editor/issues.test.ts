import { describe, expect, it } from 'vitest';
import type { ValidationError } from '@qodalis/site-engine';
import { blockIdsWithErrors, fieldErrors, groupByBlock } from './issues';

const err = (path: string, blockId: string | undefined, message = path): ValidationError => ({ path, blockId, code: 'required', message });

const errors = [
  err('blocks[0].settings.title', 'a', 'Title is required'),
  err('blocks[0].settings.items[1].title', 'a', 'Row title is required'),
  err('blocks[1].children[0].settings.link.url', 'b', 'Bad URL'),
  err('blocks[0].settings.title', 'a', 'second error for title'),
  err('blocks[0].type', 'a', 'type problem'),
  err('blocks', undefined, 'Too many blocks'),
];

describe('groupByBlock', () => {
  it('groups by block id and keeps errors without one under the empty id', () => {
    const map = groupByBlock(errors);
    expect(map.get('a')).toHaveLength(4);
    expect(map.get('b')).toHaveLength(1);
    expect(map.get('')).toHaveLength(1);
    expect(groupByBlock([]).size).toBe(0);
  });
});

describe('fieldErrors', () => {
  it('maps settings paths to the first message', () => {
    const map = fieldErrors(errors, 'a');
    expect([...map.keys()]).toEqual(['title', 'items[1].title']);
    expect(map.get('title')).toBe('Title is required');
    expect(map.get('items[1].title')).toBe('Row title is required');
  });
  it('strips nested block prefixes and ignores other blocks and non-settings paths', () => {
    expect(fieldErrors(errors, 'b').get('link.url')).toBe('Bad URL');
    expect(fieldErrors(errors, 'zz').size).toBe(0);
    expect(fieldErrors([err('blocks[0].children[1].children[2].settings.body', 'q', 'm')], 'q').get('body')).toBe('m');
  });
});

describe('blockIdsWithErrors', () => {
  it('lists the blocks with errors', () => {
    expect([...blockIdsWithErrors(errors)].sort()).toEqual(['a', 'b']);
    expect(blockIdsWithErrors([]).size).toBe(0);
  });
});
