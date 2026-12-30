import { describe, expect, it } from 'vitest';
import { ERROR_CODES, friendlyCode } from './errors';
import { messages } from './messages';

const en = (messages.site as unknown as Record<string, Record<string, string>>).en;

describe('the friendly error texts', () => {
  it('has an English text for every code', () => {
    for (const code of ERROR_CODES) expect(en[`errors.${code}`], code).toBeTruthy();
  });

  it('has no text for a code that is not listed', () => {
    const keys = Object.keys(en).filter(k => k.startsWith('errors.')).map(k => k.slice('errors.'.length));
    expect(keys.sort()).toEqual([...ERROR_CODES].sort());
  });
});

describe('friendlyCode', () => {
  const refusal = (body: Record<string, unknown>, status = 400) => ({ status, body });

  it('is the code of a listed refusal', () => {
    expect(friendlyCode(refusal({ code: 'item_page_exists' }, 409))).toBe('item_page_exists');
    expect(friendlyCode(refusal({ code: 'something_else' }))).toBeUndefined();
    expect(friendlyCode(new Error('x'))).toBeUndefined();
  });

  it('is the first error of an invalid document when it has a text', () => {
    expect(friendlyCode(refusal({ code: 'invalid_document', errors: [{ path: 'itemCollection', code: 'unknown_collection', message: 'm' }, { path: 'b', code: 'unknown_field', message: 'm' }] }))).toBe('unknown_collection');
    expect(friendlyCode(refusal({ code: 'invalid_document', errors: [{ path: 'x', code: 'required', message: 'm' }, { path: 'b', code: 'unknown_field', message: 'm' }] }))).toBeUndefined();
    expect(friendlyCode(refusal({ code: 'invalid_document' }))).toBeUndefined();
  });

  it('has the texts of the data codes', () => {
    for (const code of ['item_page_exists', 'unknown_collection', 'not_an_item_collection', 'collection_not_allowed', 'source_unavailable', 'no_data_explorer', 'unknown_source', 'query_failed', 'unknown_field', 'multiple_paged_lists', 'item_block_outside_item_page', 'home_page', 'has_children', 'invalid_parent']) {
      expect(ERROR_CODES, code).toContain(code);
    }
    expect(en['errors.item_page_exists']).toBe('This parent already has an item page. A parent can have only one.');
  });
});
