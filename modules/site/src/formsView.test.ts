import { describe, expect, it } from 'vitest';
import { blankField, cellText, editField, emptyFormValues, fieldProblems, formInputFrom, formProblems, formValuesFrom, moveItem, prunePublicFields, publicFieldsProblem, retentionProblem, slugName, submissionKeys, textProblem, toFormField, type EditField } from './formsView';

const field = (extra: Partial<EditField> = {}): EditField => ({ ...blankField(), name: 'email', label: 'Email', ...extra });

describe('field names', () => {
  it('makes a name from a label', () => {
    expect(slugName('Your e-mail')).toBe('your_e_mail');
    expect(slugName('Café Nom')).toBe('cafe_nom');
    expect(slugName('2nd choice')).toBe('f_2nd_choice');
    expect(slugName('???')).toBe('');
    expect(slugName('a'.repeat(60))).toHaveLength(40);
  });

  it('follows the label while the name is still the one made from it', () => {
    const [first] = editField([field({ name: '', label: '' })], 0, { label: 'Phone number' });
    expect(first.name).toBe('phone_number');
    const [again] = editField([first], 0, { label: 'Phone' });
    expect(again.name).toBe('phone');
    const [kept] = editField([field({ name: 'custom', label: 'Email' })], 0, { label: 'Mail' });
    expect(kept.name).toBe('custom');
  });
});

describe('fieldProblems', () => {
  it('accepts a good field', () => {
    expect(fieldProblems([field()])).toEqual({});
  });

  it('checks the name: required, format, reserved, duplicate', () => {
    const fields = [field({ name: '' }), field({ name: 'Bad Name' }), field({ name: '1abc' }), field({ name: 'a'.repeat(41) }), field({ name: 'website' }), field({ name: '_page' }), field({ name: '_block' }), field({ name: '_consent' }), field({ name: 'same' }), field({ name: 'same' }), field({ name: 'a'.repeat(40) })];
    const out = fieldProblems(fields);
    expect(fields.map(f => out[f.key]?.name)).toEqual(['required', 'format', 'format', 'format', 'reserved', 'reserved', 'reserved', 'reserved', 'duplicate', 'duplicate', undefined]);
  });

  it('needs a label of 1 to 100 characters', () => {
    const out = fieldProblems([field({ label: '' }), field({ name: 'b', label: 'x'.repeat(101) })]);
    expect(Object.values(out).map(p => p.label)).toEqual(['required', 'long']);
  });

  it('checks maxLength only for the types that take one', () => {
    const out = fieldProblems([field({ maxLength: 'abc' }), field({ name: 'b', maxLength: '0' }), field({ name: 'c', maxLength: '5001' }), field({ name: 'd', maxLength: '200' }), field({ name: 'e', type: 'checkbox', maxLength: 'zzz' })]);
    expect(Object.values(out).map(p => p.maxLength)).toEqual(['number', 'number', 'number']);
  });

  it('keeps a placeholder to 200 characters and an option to 200', () => {
    const out = fieldProblems([field({ placeholder: 'x'.repeat(200) }), field({ name: 'b', placeholder: 'x'.repeat(201) }), field({ name: 'c', type: 'select', options: `a\n${'y'.repeat(201)}` })]);
    expect(Object.values(out).map(p => [p.placeholder, p.options])).toEqual([['long', undefined], [undefined, 'long']]);
  });

  it('needs 1 to 50 options for a select', () => {
    const many = Array.from({ length: 51 }, (_, i) => `o${i}`).join('\n');
    const out = fieldProblems([field({ type: 'select', options: '  \n' }), field({ name: 'b', type: 'select', options: many }), field({ name: 'c', type: 'select', options: 'a\nb' }), field({ name: 'd', type: 'text', options: '' })]);
    expect(Object.values(out).map(p => p.options)).toEqual(['required', 'many']);
  });
});

describe('the whole form', () => {
  const valid = () => ({ ...emptyFormValues(), name: 'Contact', fields: [field()], successMessage: 'Thanks', errorMessage: 'Oops' });

  it('is valid with a name, a field, messages and a button text', () => {
    expect(formProblems(valid())).toEqual([]);
  });

  it('lists what is wrong', () => {
    expect(formProblems({ ...valid(), name: '' })).toContain('name');
    expect(formProblems({ ...valid(), fields: [] })).toContain('count');
    expect(formProblems({ ...valid(), fields: Array.from({ length: 31 }, (_, i) => field({ name: `f${i}` })) })).toContain('count');
    expect(formProblems({ ...valid(), fields: [field({ name: 'website' })] })).toContain('fields');
    expect(formProblems({ ...valid(), submitLabel: '' })).toContain('submitLabel');
    expect(formProblems({ ...valid(), successMessage: '' })).toContain('successMessage');
    expect(formProblems({ ...valid(), errorMessage: '' })).toContain('errorMessage');
    expect(formProblems({ ...valid(), consentLabel: 'x'.repeat(301) })).toContain('consentLabel');
    expect(formProblems({ ...valid(), retentionDays: '-1' })).toContain('retention');
  });

  it('holds the limits of the server: submit label 60, consent 300, messages 500, name 100', () => {
    expect(formProblems({ ...valid(), submitLabel: 'x'.repeat(60), consentLabel: 'x'.repeat(300), successMessage: 'x'.repeat(500), errorMessage: 'x'.repeat(500), name: 'x'.repeat(100) })).toEqual([]);
    expect(formProblems({ ...valid(), submitLabel: 'x'.repeat(61) })).toEqual(['submitLabel']);
    expect(formProblems({ ...valid(), successMessage: 'x'.repeat(501) })).toEqual(['successMessage']);
    expect(formProblems({ ...valid(), errorMessage: 'x'.repeat(501) })).toEqual(['errorMessage']);
    expect(formProblems({ ...valid(), name: 'x'.repeat(101) })).toEqual(['name']);
  });

  it('allows an empty consent text and 30 fields', () => {
    expect(formProblems({ ...valid(), consentLabel: '', fields: Array.from({ length: 30 }, (_, i) => field({ name: `f${i}` })) })).toEqual([]);
  });

  it('checks the retention: a whole number from 0 to 3650', () => {
    expect([retentionProblem('0'), retentionProblem('3650'), retentionProblem('3651'), retentionProblem('1.5'), retentionProblem(''), retentionProblem('abc')]).toEqual([null, null, 'range', 'range', 'required', 'range']);
  });

  it('checks the length of a text', () => {
    expect([textProblem(' ', 5), textProblem('abcdef', 5), textProblem('abcde', 5), textProblem('', 5, true)]).toEqual(['required', 'long', null, null]);
  });
});

describe('the API shape', () => {
  it('leaves empty optional values out', () => {
    expect(toFormField(field())).toEqual({ name: 'email', label: 'Email', type: 'text', required: false });
    expect(toFormField(field({ type: 'email', required: true, maxLength: '80', placeholder: ' you@x.com ' }))).toEqual({ name: 'email', label: 'Email', type: 'email', required: true, maxLength: 80, placeholder: 'you@x.com' });
    expect(toFormField(field({ type: 'select', options: 'a\n\n b \n', maxLength: '10' }))).toEqual({ name: 'email', label: 'Email', type: 'select', required: false, options: ['a', 'b'] });
  });

  it('round trips a form', () => {
    const api = { id: 'f', siteId: 's', name: 'Contact', fields: [{ name: 'topic', label: 'Topic', type: 'select' as const, required: true, options: ['a', 'b'] }], submitLabel: 'Send', successMessage: 'Thanks', errorMessage: 'Oops', consentLabel: null, notify: true, moderation: true, retentionDays: 30, publicFields: [] as string[], updatedAt: '', submissionCount: 0, newCount: 0 };
    const values = formValuesFrom(api);
    expect(values.consentLabel).toBe('');
    expect(values.retentionDays).toBe('30');
    const { id: _i, siteId: _s, updatedAt: _u, submissionCount: _c, newCount: _n, ...input } = api;
    void [_i, _s, _u, _c, _n];
    expect(formInputFrom(values)).toEqual(input);
    expect(formInputFrom({ ...values, consentLabel: ' I agree ' }).consentLabel).toBe('I agree');
  });
});

describe('lists and submissions', () => {
  it('moves an item one place', () => {
    expect(moveItem([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
    expect(moveItem([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
    expect(moveItem([1, 2, 3], 2, 1)).toEqual([1, 2, 3]);
  });

  it('shows booleans as yes and no', () => {
    expect([cellText(true, 'Y', 'N'), cellText(false, 'Y', 'N'), cellText('x', 'Y', 'N'), cellText(undefined, 'Y', 'N')]).toEqual(['Y', 'N', 'x', '']);
  });

  it('lists the form fields then the keys of fields that are gone, without the consent', () => {
    const keys = submissionKeys({ fields: [{ name: 'a', label: 'A', type: 'text', required: false }] }, [{ id: '1', formId: 'f', createdAt: '', pagePath: '/', status: 'new', data: { a: '1', old: '2', _consent: true } }]);
    expect(keys).toEqual([{ name: 'a', label: 'A' }, { name: 'old', label: 'old' }]);
  });
});

describe('public fields', () => {
  it('starts empty and comes from the form', () => {
    expect(emptyFormValues().publicFields).toEqual([]);
    expect(formValuesFrom({ ...{ id: 'f', siteId: 's', name: 'C', fields: [], submitLabel: 'S', successMessage: 'a', errorMessage: 'b', consentLabel: null, notify: false, retentionDays: 0, updatedAt: '', submissionCount: 0, newCount: 0 }, publicFields: ['a'] }).publicFields).toEqual(['a']);
  });

  it('keeps only the names of existing fields, once, in the order of the fields', () => {
    const fields = [field({ name: 'b' }), field({ name: 'a' }), field({ name: '' })];
    expect(prunePublicFields(['a', 'zzz', 'b', 'a', ''], fields)).toEqual(['b', 'a']);
    expect(formInputFrom({ ...emptyFormValues(), name: 'C', fields: [field({ name: 'a' })], publicFields: ['a', 'gone'] }).publicFields).toEqual(['a']);
  });

  it('refuses names of unknown fields and more than 30', () => {
    expect(publicFieldsProblem(['a'], [field({ name: 'a' })])).toBeNull();
    expect(publicFieldsProblem(['x'], [field({ name: 'a' })])).toBe('unknown');
    const many = Array.from({ length: 31 }, (_, i) => field({ name: `f${i}` }));
    expect(publicFieldsProblem(many.map(f => f.name), many)).toBe('count');
    const valid = { ...emptyFormValues(), name: 'C', fields: [field()], successMessage: 'a', errorMessage: 'b' };
    expect(formProblems(valid)).toEqual([]);
    expect(formProblems({ ...valid, publicFields: ['nope'] })).toContain('publicFields');
  });
});

describe('reserved public fields', () => {
  it('refuses id and createdAt, and drops them when pruning', async () => {
    const { publicFieldsProblem, prunePublicFields, RESERVED_PUBLIC } = await import('./formsView');
    expect(RESERVED_PUBLIC).toEqual(['id', 'createdAt']);
    const fields = [{ name: 'id' }, { name: 'createdAt' }, { name: 'email' }];
    expect(publicFieldsProblem(['id'], fields)).toBe('reserved');
    expect(publicFieldsProblem(['email'], fields)).toBeNull();
    expect(prunePublicFields(['id', 'createdAt', 'email'], fields)).toEqual(['email']);
  });
});
