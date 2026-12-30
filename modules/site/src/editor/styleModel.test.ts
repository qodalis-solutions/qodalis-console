import { describe, expect, it } from 'vitest';
import { box, deepFreeze, docOf, leaf } from './testing';
import { setHidden, setStyle } from './model';
import { effective, groupKeys, groupOf, hiddenDevices, overridesOf, setHiddenDevices, setStyleValue, withoutLegacyHide } from './styleModel';

describe('the cascade', () => {
  const block = deepFreeze({ ...leaf('a'), style: { base: { paddingTop: 'lg', hidden: true }, tablet: { paddingTop: 'md' } } });
  it('reads a layer from its own value, else tablet from base and mobile from tablet then base', () => {
    expect(effective(block, 'base', 'paddingTop')).toEqual({ value: 'lg', from: 'base', own: true });
    expect(effective(block, 'tablet', 'paddingTop')).toEqual({ value: 'md', from: 'tablet', own: true });
    expect(effective(block, 'mobile', 'paddingTop')).toEqual({ value: 'md', from: 'tablet', own: false });
    expect(effective(block, 'mobile', 'hidden')).toEqual({ value: true, from: 'base', own: false });
    expect(effective(block, 'mobile', 'gap')).toEqual({ value: undefined, from: null, own: false });
  });
  it('treats null and empty text as absent, like the engine', () => {
    const b = { ...leaf('a'), style: { base: { paddingTop: '' as string }, tablet: { paddingTop: 'sm' } } };
    expect(effective(b, 'tablet', 'paddingTop').own).toBe(true);
    expect(effective(b, 'base', 'paddingTop').value).toBeUndefined();
  });
  it('knows which layers hold something', () => {
    expect(overridesOf(block)).toEqual({ mobile: false, tablet: true, desktop: true });
    expect(overridesOf(leaf('a'))).toEqual({ mobile: false, tablet: false, desktop: false });
  });
});

describe('setStyleValue', () => {
  it('writes one key of one layer and keeps the rest', () => {
    const b = deepFreeze({ ...leaf('a'), style: { base: { paddingTop: 'lg' } } });
    expect(setStyleValue(b, 'mobile', 'gap', 'sm').style).toEqual({ base: { paddingTop: 'lg' }, mobile: { gap: 'sm' } });
  });
  it('removes the key, then the empty layer, then the empty style', () => {
    const b = deepFreeze({ ...leaf('a'), style: { base: { paddingTop: 'lg' }, tablet: { gap: 'sm', width: 'wide' } } });
    const one = setStyleValue(b, 'tablet', 'gap', undefined);
    expect(one.style).toEqual({ base: { paddingTop: 'lg' }, tablet: { width: 'wide' } });
    const two = setStyleValue(setStyleValue(one, 'tablet', 'width', undefined), 'base', 'paddingTop', undefined);
    expect('style' in two).toBe(false);
  });
});

describe('hidden', () => {
  it('moves the legacy hideOn into style as the engine does', () => {
    expect(withoutLegacyHide({ ...leaf('a'), hideOn: ['mobile'] }).style).toEqual({ mobile: { hidden: true } });
    expect(withoutLegacyHide({ ...leaf('a'), hideOn: ['tablet'] }).style).toEqual({ tablet: { hidden: true }, mobile: { hidden: false } });
    expect(withoutLegacyHide({ ...leaf('a'), hideOn: ['desktop'] }).style).toEqual({ base: { hidden: true }, tablet: { hidden: false } });
    expect(withoutLegacyHide({ ...leaf('a'), hideOn: ['mobile', 'tablet', 'desktop'] }).style).toEqual({ base: { hidden: true } });
    expect('hideOn' in withoutLegacyHide({ ...leaf('a'), hideOn: [] })).toBe(false);
  });
  it('a hidden the style sets wins over hideOn', () => {
    expect(withoutLegacyHide({ ...leaf('a'), hideOn: ['mobile'], style: { mobile: { hidden: false } } }).style).toEqual({ mobile: { hidden: false } });
  });
  it('reads the devices after the cascade and writes them independently', () => {
    expect(hiddenDevices({ ...leaf('a'), style: { base: { hidden: true } } })).toEqual(['mobile', 'tablet', 'desktop']);
    expect(hiddenDevices({ ...leaf('a'), style: { base: { hidden: true }, tablet: { hidden: false } } })).toEqual(['desktop']);
    expect(hiddenDevices({ ...leaf('a'), hideOn: ['tablet'] })).toEqual(['tablet']);
    for (const list of [[], ['mobile'], ['tablet'], ['desktop'], ['mobile', 'desktop'], ['tablet', 'desktop'], ['mobile', 'tablet', 'desktop'], ['mobile', 'tablet']] as const) {
      expect(hiddenDevices(setHiddenDevices(leaf('a'), list))).toEqual(list);
    }
  });
  it('keeps the other style keys and works through the document', () => {
    const doc = deepFreeze(docOf(box('s', 'section', [{ ...leaf('a'), style: { base: { gap: 'sm' } } }])));
    const next = setHidden(doc, 'a', ['tablet']);
    expect(next.blocks[0].children![0].style).toEqual({ base: { gap: 'sm' }, tablet: { hidden: true }, mobile: { hidden: false } });
    expect(setStyle(doc, 'a', 'mobile', 'width', 'full').blocks[0].children![0].style).toEqual({ base: { gap: 'sm' }, mobile: { width: 'full' } });
  });
});

describe('groups', () => {
  it('groups by name and leaves unknown names in More, in the order of the keys', () => {
    expect(groupOf('paddingTop')).toBe('spacing');
    expect(groupOf('gap')).toBe('spacing');
    expect(groupOf('minHeight')).toBe('size');
    expect(groupOf('hidden')).toBe('visibility');
    expect(groupOf('sparkle')).toBe('more');
    const known = { hidden: { abbr: 'h', kind: 'boolean' as const }, sparkle: { abbr: 's', kind: 'enum' as const }, gap: { abbr: 'g', kind: 'enum' as const } };
    expect(groupKeys(['hidden', 'sparkle', 'gap', 'nope'], known)).toEqual([{ group: 'spacing', keys: ['gap'] }, { group: 'visibility', keys: ['hidden'] }, { group: 'more', keys: ['sparkle'] }]);
  });
});
