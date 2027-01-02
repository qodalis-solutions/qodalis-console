// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderPreviewBlock, renderPreviewDocument as renderPreview } from '@qodalis/site-engine';
import { renderSite, unmountSite } from './test/mount';

vi.mock('@qodalis/site-engine', async orig => {
  const real = await orig<typeof import('@qodalis/site-engine')>();
  return { ...real, renderPreviewDocument: vi.fn(real.renderPreviewDocument), renderPreviewBlock: vi.fn(real.renderPreviewBlock) };
});

beforeEach(() => localStorage.clear());
afterEach(() => {
  unmountSite();
  vi.mocked(renderPreviewBlock).mockReset();
  vi.unstubAllGlobals();
});

const frame = () => screen.getByTestId('preview-frame') as HTMLIFrameElement;
const typeIn = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const row = (name: RegExp) => screen.getByRole('treeitem', { name });

/** jsdom does not load a srcdoc: the frame's own document is written with it and `load` fired, as the browser does. */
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
  // jsdom also fires its own load for the blank frame, a little later: let it come before the test measures anything
  await new Promise(r => setTimeout(r, 30));
  return doc;
}

describe('preview without reloading', () => {
  it('changes the text in the loaded frame and keeps the iframe, its document, the other nodes, the scroll and the selection', async () => {
    const doc = await openLoaded();
    const iframe = frame();
    const srcdoc = iframe.srcdoc;
    const blocks = [...doc.querySelectorAll('[data-block-id]')];
    expect(blocks.length).toBeGreaterThan(1);
    const heading = doc.body.querySelector('h1, h2, h3')!;
    expect(heading.textContent).toContain('Hero p2');
    const win = doc.defaultView as unknown as { scrollY: number; scrollTo: ReturnType<typeof vi.fn> };
    Object.defineProperty(win, 'scrollY', { value: 240, configurable: true });
    win.scrollTo = vi.fn();
    win.dispatchEvent(new Event('scroll'));
    // a block's rectangle is read again after the update
    const last = blocks[blocks.length - 1] as HTMLElement;
    const rect = vi.fn(() => ({ left: 0, top: 0, width: 10, height: 10, right: 10, bottom: 10, x: 0, y: 0, toJSON: () => ({}) }));
    last.getBoundingClientRect = rect;
    const loadsBefore = rect.mock.calls.length;
    const selected = screen.getByTestId('canvas-selection');

    const own = doc.createElement('style');
    own.setAttribute('data-qd-editor', '');
    doc.head.appendChild(own);

    typeIn(/^Title/, 'Brand new');
    await waitFor(() => expect(doc.body.textContent).toContain('Brand new'));

    expect(frame()).toBe(iframe);
    expect(iframe.contentDocument).toBe(doc);
    expect(iframe.srcdoc).toBe(srcdoc);
    expect(doc.body.textContent).not.toContain('Hero p2');
    expect(doc.body.querySelector('h1, h2, h3')).toBe(heading);
    expect([...doc.querySelectorAll('[data-block-id]')].every((n, i) => n === blocks[i])).toBe(true);
    expect(win.scrollTo).not.toHaveBeenCalled();
    expect(win.scrollY).toBe(240);
    expect(row(/^Hero/).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('canvas-selection')).toBeTruthy();
    expect(selected).toBeTruthy();
    expect(rect.mock.calls.length).toBeGreaterThan(loadsBefore);
    // our own style of the editing layer is still in the page
    expect(own.parentNode).toBe(doc.head);
  });

  it('keeps the last page under the notice when the engine fails', async () => {
    const doc = await openLoaded();
    const heading = doc.body.querySelector('h1, h2, h3')!;
    // The Title field here is the selected block's: an edit of one block is drawn on its own (`renderPreviewBlock`) when the
    // frame is loaded, and only when it is not is the whole page rendered. Whether the frame counts as loaded at this moment
    // depends on when jsdom's own `load` of the blank frame came, so the block render fails too: the page is rendered whole
    // in both cases (as it is when the engine cannot render the block alone) and the engine's failure is the one that is shown.
    vi.mocked(renderPreviewBlock).mockImplementation(() => {
      throw new Error('no block');
    });
    vi.mocked(renderPreview).mockImplementationOnce(() => {
      throw new Error('Engine broke');
    });
    typeIn(/^Title/, 'Broken');
    expect(await screen.findByText('Engine broke', {}, { timeout: 5000 })).toBeTruthy();
    expect(doc.body.textContent).toContain('Hero p2');
    expect(doc.body.querySelector('h1, h2, h3')).toBe(heading);
    // and the next good render goes in place again
    typeIn(/^Title/, 'Fixed');
    await waitFor(() => expect(doc.body.textContent).toContain('Fixed'), { timeout: 5000 });
    expect(frame().contentDocument).toBe(doc);
  });

  it('sets the srcdoc again when the frame document cannot be morphed', async () => {
    const doc = await openLoaded();
    const before = frame().srcdoc;
    doc.body.remove();
    typeIn(/^Title/, 'Brand new');
    await waitFor(() => expect(frame().srcdoc).not.toBe(before));
    expect(frame().srcdoc).toContain('Brand new');
  });

  it('uses the srcdoc for every render until the frame has loaded', async () => {
    await renderSite('/s1/pages/p2');
    await screen.findByRole('tree', { name: 'Outline' });
    await waitFor(() => expect(frame().srcdoc).toContain('Hero p2'));
    fireEvent.click(row(/^Hero/));
    typeIn(/^Title/, 'Early');
    await waitFor(() => expect(frame().srcdoc).toContain('Early'));
  });
});
