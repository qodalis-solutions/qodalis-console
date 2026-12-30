// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderPreviewDocument as renderPreview, renderPreviewBlock } from '@qodalis/site-engine';
import { renderSite, unmountSite } from './test/mount';

vi.mock('@qodalis/site-engine', async orig => {
  const real = await orig<typeof import('@qodalis/site-engine')>();
  return { ...real, renderPreviewDocument: vi.fn(real.renderPreviewDocument), renderPreviewBlock: vi.fn(real.renderPreviewBlock) };
});

beforeEach(() => {
  localStorage.clear();
  vi.mocked(renderPreview).mockClear();
  vi.mocked(renderPreviewBlock).mockClear();
});
afterEach(() => {
  unmountSite();
  vi.unstubAllGlobals();
});

const frame = () => screen.getByTestId('preview-frame') as HTMLIFrameElement;
const typeIn = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const row = (name: RegExp) => screen.getByRole('treeitem', { name });

function loadFrame() {
  const doc = frame().contentDocument!;
  doc.open();
  doc.write(frame().srcdoc);
  doc.close();
  fireEvent.load(frame());
  return doc;
}

async function openLoaded() {
  await renderSite('/s1/pages/p2');
  await screen.findByRole('tree', { name: 'Outline' });
  await waitFor(() => expect(frame().srcdoc).toContain('Hero p2'));
  fireEvent.click(row(/^Hero/));
  const doc = loadFrame();
  // the preview settles (the media and collections lists make the bundle new once): the next edit is measured against the page that is shown
  await new Promise(r => setTimeout(r, 400));
  return doc;
}

describe('partial update of one block', () => {
  it('typing in the form renders only that block, in the same document, keeping the other nodes and the scroll', async () => {
    const doc = await openLoaded();
    const blocks = [...doc.querySelectorAll('[data-block-id]')];
    const win = doc.defaultView as unknown as { scrollY: number; scrollTo: ReturnType<typeof vi.fn> };
    Object.defineProperty(win, 'scrollY', { value: 180, configurable: true });
    win.scrollTo = vi.fn();
    const fullBefore = vi.mocked(renderPreview).mock.calls.length;
    const iframe = frame();
    typeIn(/^Title/, 'Partial title');
    await waitFor(() => expect(doc.body.textContent).toContain('Partial title'));
    expect(vi.mocked(renderPreviewBlock)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(renderPreview).mock.calls.length).toBe(fullBefore);
    expect(frame()).toBe(iframe);
    expect(iframe.contentDocument).toBe(doc);
    expect([...doc.querySelectorAll('[data-block-id]')].every((n, i) => n === blocks[i])).toBe(true);
    expect(win.scrollTo).not.toHaveBeenCalled();
    expect(win.scrollY).toBe(180);
    // a second edit is partial too
    typeIn(/^Title/, 'Second');
    await waitFor(() => expect(doc.body.textContent).toContain('Second'));
    expect(vi.mocked(renderPreviewBlock)).toHaveBeenCalledTimes(2);
  });

  it('renders the whole page when the change is structural (a block is deleted)', async () => {
    const doc = await openLoaded();
    const fullBefore = vi.mocked(renderPreview).mock.calls.length;
    fireEvent.keyDown(screen.getByTestId('canvas'), { key: 'Delete' });
    await waitFor(() => expect(vi.mocked(renderPreview).mock.calls.length).toBeGreaterThan(fullBefore), { timeout: 5000 });
    await waitFor(() => expect(doc.body.textContent).not.toContain('Hero p2'), { timeout: 5000 });
    expect(vi.mocked(renderPreviewBlock)).not.toHaveBeenCalled();
  });

  it('renders the whole page when the engine cannot render the block alone', async () => {
    const doc = await openLoaded();
    vi.mocked(renderPreviewBlock).mockImplementationOnce(() => {
      throw new Error('no block');
    });
    const fullBefore = vi.mocked(renderPreview).mock.calls.length;
    typeIn(/^Title/, 'Fallback');
    await waitFor(() => expect(doc.body.textContent).toContain('Fallback'));
    expect(vi.mocked(renderPreview).mock.calls.length).toBeGreaterThan(fullBefore);
    expect(frame().contentDocument).toBe(doc);
  });

  it('renders the whole page when the page title changes with the block', async () => {
    const doc = await openLoaded();
    const fullBefore = vi.mocked(renderPreview).mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Page settings' }));
    await waitFor(() => expect(screen.getAllByLabelText(/^Title/).length).toBeGreaterThan(0));
    typeIn(/^Title/, 'A new page title');
    await waitFor(() => expect(vi.mocked(renderPreview).mock.calls.length).toBeGreaterThan(fullBefore));
    expect(frame().contentDocument).toBe(doc);
  });
});

const dbl = (el: Element) => fireEvent(el, new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: 3, clientY: 3 }));
const keyOn = (el: Element, k: string) => fireEvent.keyDown(el, { key: k });

describe('in-place editing in the editor', () => {
  it('waits to render into the page while a text is edited, then keeps the edit as one undo step', async () => {
    const doc = await openLoaded();
    const heading = doc.querySelector<HTMLElement>('[data-qs-field="title"]')!;
    expect(heading.textContent).toContain('Hero p2');
    dbl(heading);
    expect(heading.getAttribute('contenteditable')).toBe('plaintext-only');
    heading.textContent = 'Typed in place';
    fireEvent(heading, new Event('input', { bubbles: true }));
    const blocksBefore = vi.mocked(renderPreviewBlock).mock.calls.length;
    const fullBefore = vi.mocked(renderPreview).mock.calls.length;
    // something else changes the draft meanwhile: nothing is rendered into the page until the edit ends
    typeIn(/^Eyebrow/, 'Early bird');
    await new Promise(r => setTimeout(r, 400));
    expect(vi.mocked(renderPreviewBlock).mock.calls.length).toBe(blocksBefore);
    expect(vi.mocked(renderPreview).mock.calls.length).toBe(fullBefore);
    expect(doc.body.textContent).not.toContain('Early bird');
    expect(doc.querySelector('[data-qs-field="title"]')).toBe(heading);
    expect(heading.textContent).toBe('Typed in place');
    keyOn(heading, 'Enter');
    await waitFor(() => expect(doc.body.textContent).toContain('Early bird'));
    // the element is the engine's again: same node, no editing attributes, the new text
    expect(doc.querySelector('[data-qs-field="title"]')).toBe(heading);
    expect(heading.hasAttribute('contenteditable')).toBe(false);
    expect(heading.textContent).toBe('Typed in place');
    expect((screen.getByLabelText(/^Title/) as HTMLInputElement).value).toBe('Typed in place');
    // one undo takes back the text and only the text
    fireEvent.click(screen.getByRole('button', { name: /^Undo/ }));
    await waitFor(() => expect(doc.querySelector('[data-qs-field="title"]')!.textContent).toContain('Hero p2'));
    expect((screen.getByLabelText(/^Eyebrow/) as HTMLInputElement).value).toBe('Early bird');
    fireEvent.click(screen.getByRole('button', { name: /^Redo/ }));
    await waitFor(() => expect(doc.querySelector('[data-qs-field="title"]')!.textContent).toBe('Typed in place'));
  });
});
