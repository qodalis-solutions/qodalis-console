import { describe, expect, it } from 'vitest';
import { changedBlocks } from './blockDiff';
import { updateSettings } from './model';
import { box, deepFreeze, docOf, leaf } from './testing';

const base = () => deepFreeze(docOf(leaf('a', 'heading', { text: 'A' }), box('s', 'section', [box('c', 'columns', [leaf('b', 'richText', { body: 'B' }), leaf('d')]), leaf('e')]), leaf('z')));

describe('changedBlocks', () => {
  it('says none for the same document and for an equal copy', () => {
    const doc = base();
    expect(changedBlocks(doc, doc)).toEqual({ kind: 'none' });
    expect(changedBlocks(doc, JSON.parse(JSON.stringify(doc)))).toEqual({ kind: 'none' });
  });

  it('finds the one block whose settings changed, at any depth', () => {
    const doc = base();
    expect(changedBlocks(doc, updateSettings(doc, 'a', { text: 'new' }))).toEqual({ kind: 'one', id: 'a' });
    expect(changedBlocks(doc, updateSettings(doc, 'b', { body: 'new' }))).toEqual({ kind: 'one', id: 'b' });
    expect(changedBlocks(doc, updateSettings(doc, 's', { gap: 'lg' }))).toEqual({ kind: 'one', id: 's' });
  });

  it('counts a change of hide-on as a change of that block', () => {
    const doc = base();
    const next = { ...doc, blocks: doc.blocks.map(b => (b.id === 'z' ? { ...b, hideOn: ['mobile' as const] } : b)) };
    expect(changedBlocks(doc, next)).toEqual({ kind: 'one', id: 'z' });
  });

  it('says many when more than one block changed', () => {
    const doc = base();
    const next = updateSettings(updateSettings(doc, 'a', { text: 'x' }), 'b', { body: 'y' });
    expect(changedBlocks(doc, next)).toEqual({ kind: 'many' });
    // a parent and its child
    expect(changedBlocks(doc, updateSettings(updateSettings(doc, 's', { gap: 'lg' }), 'e', { body: 'q' }))).toEqual({ kind: 'many' });
  });

  it('says structure for an added, removed, moved or retyped block', () => {
    const doc = base();
    expect(changedBlocks(doc, { ...doc, blocks: [...doc.blocks, leaf('n')] })).toEqual({ kind: 'structure' });
    expect(changedBlocks(doc, { ...doc, blocks: doc.blocks.slice(1) })).toEqual({ kind: 'structure' });
    expect(changedBlocks(doc, { ...doc, blocks: [doc.blocks[2], doc.blocks[1], doc.blocks[0]] })).toEqual({ kind: 'structure' });
    expect(changedBlocks(doc, { ...doc, blocks: doc.blocks.map(b => (b.id === 'z' ? { ...b, type: 'heading' } : b)) })).toEqual({ kind: 'structure' });
    // a block moved into another container
    const s = doc.blocks[1];
    const moved = { ...doc, blocks: [doc.blocks[0], { ...s, children: [s.children![0], { ...s.children![1] }, { ...doc.blocks[2] }] }] };
    expect(changedBlocks(doc, moved)).toEqual({ kind: 'structure' });
  });

  it('says structure when the document itself changed, and structure wins over a settings change', () => {
    const doc = base();
    expect(changedBlocks(doc, { ...doc, version: 2 as never })).toEqual({ kind: 'structure' });
    const both = updateSettings({ ...doc, blocks: [...doc.blocks, leaf('n')] }, 'a', { text: 'x' });
    expect(changedBlocks(doc, both)).toEqual({ kind: 'structure' });
  });
});
