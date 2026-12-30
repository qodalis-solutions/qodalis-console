import { canvasBlock } from './previewSafe';
import { renderPreviewBlock, type DataRow, type SiteBundle } from '@qodalis/site-engine';
import { changedBlocks, type BlockDiff } from './blockDiff';
import type { PageDraft } from './draft';
import { previewBundle } from './preview';
import { partPreviewBundle, type PartDraft } from './partPreview';

/** The part editor's preview: which part is edited (its document is the state's `draft.document`) and the text of the neutral shell. */
export interface PreviewPart extends Omit<PartDraft, 'document'> {
  placeholder: string;
}

/** Everything one render of the preview depends on. */
export interface PreviewState {
  bundle: SiteBundle;
  pageId: string;
  draft: PageDraft;
  path?: string;
  pageInfo?: { kind: 'page' | 'item'; itemCollection: string | null };
  data?: Record<string, DataRow[]>;
  /** The part editor: the part being edited (the preview is the neutral shell around it, the bundle the site's). */
  part?: PreviewPart;
}

/** The same sample data: the same object, or the same collections with the same rows (the editor builds a new object after every edit). */
export function sameData(a: PreviewState['data'], b: PreviewState['data']): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => a[k] === b[k]);
}

/** What differs between two renders: null when something other than the page's blocks does (the site, the page's title, layout, address, kind or SEO, the sample data). */
function blockDiffOf(prev: PreviewState, next: PreviewState): BlockDiff | null {
  if (prev.bundle !== next.bundle || prev.pageId !== next.pageId || prev.path !== next.path) return null;
  if (prev.part?.id !== next.part?.id || prev.part?.kind !== next.part?.kind || prev.part?.name !== next.part?.name || prev.part?.placeholder !== next.part?.placeholder) return null;
  if (prev.pageInfo?.kind !== next.pageInfo?.kind || (prev.pageInfo?.itemCollection ?? null) !== (next.pageInfo?.itemCollection ?? null)) return null;
  if (!sameData(prev.data, next.data)) return null;
  const a = prev.draft;
  const b = next.draft;
  if (a.title !== b.title || a.slug !== b.slug || a.layout !== b.layout || a.inSitemap !== b.inSitemap || a.header !== b.header || a.footer !== b.footer || JSON.stringify(a.seo) !== JSON.stringify(b.seo)) return null;
  return changedBlocks(a.document, b.document);
}

/** The block to update on its own, or null when the whole page must be rendered (several blocks, the structure, anything page-level, nothing known to compare with). */
export function planPartial(prev: PreviewState | null, next: PreviewState): string | null {
  const diff = prev && blockDiffOf(prev, next);
  return diff && diff.kind === 'one' ? diff.id : null;
}

/** Whether the page `prev` shows is already what `next` would render. */
export function isCurrent(prev: PreviewState | null, next: PreviewState): boolean {
  return !!prev && blockDiffOf(prev, next)?.kind === 'none';
}

/** The new markup of one block of the page, or null when the engine cannot give it (it throws: the whole page is rendered then, which reports why). */
export function renderBlockHtml(state: PreviewState, blockId: string): string | null {
  const html = renderBlockRaw(state, blockId);
  return html === null ? null : canvasBlock(html);
}

function renderBlockRaw(state: PreviewState, blockId: string): string | null {
  try {
    if (state.part) {
      // the part editor: the block is in the part's document (rendered through its id) or, for a saved block and a page template, in the page
      const { bundle, pageId, partId } = partPreviewBundle(state.bundle, { ...state.part, document: state.draft.document }, state.part.placeholder);
      return renderPreviewBlock(bundle, pageId, blockId, { ...(state.data ? { data: state.data } : {}), ...(partId ? { partId } : {}) });
    }
    const bundle = previewBundle(state.bundle, { id: state.pageId, ...state.draft, ...state.pageInfo }, state.path);
    return state.data ? renderPreviewBlock(bundle, state.pageId, blockId, { data: state.data }) : renderPreviewBlock(bundle, state.pageId, blockId);
  } catch {
    return null;
  }
}
