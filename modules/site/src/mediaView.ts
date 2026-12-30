import type { Media, SiteInfo, Usage } from './api';
import { errorBody } from './api';

export const MAX_ALT = 500;

export const isImageType = (mime: string) => mime.startsWith('image/');
export const isPdfType = (mime: string) => mime === 'application/pdf';

/** Why a file is not sent: SVG is never accepted, then the type must be in the server's list and the size within its limit. */
export type Refusal = { code: 'svg' } | { code: 'type'; type: string } | { code: 'size'; size: number; max: number };

const isSvg = (file: Pick<File, 'type' | 'name'>) => file.type === 'image/svg+xml' || /\.svgz?$/i.test(file.name);

/** The browser's check before a file is sent (the server checks the first bytes again). */
export function refusalOf(file: Pick<File, 'type' | 'name' | 'size'>, info: Pick<SiteInfo, 'maxUploadBytes' | 'mediaTypes'>): Refusal | null {
  if (isSvg(file)) return { code: 'svg' };
  if (!info.mediaTypes.includes(file.type)) return { code: 'type', type: file.type || file.name.split('.').pop() || '?' };
  if (file.size > info.maxUploadBytes) return { code: 'size', size: file.size, max: info.maxUploadBytes };
  return null;
}

/** The alt text rule (a decorative picture has none): images need 1 to 500 characters (code points) once trimmed; other files have none. */
export function altProblem(alt: string, mime: string, decorative = false): 'required' | 'long' | null {
  if (!isImageType(mime) || decorative) return null;
  const text = alt.trim();
  if (text === '') return 'required';
  return [...text].length > MAX_ALT ? 'long' : null;
}

/** A server refusal of an upload as a code the page has a text for, or null (show the server's message). */
export function uploadFailure(err: unknown): 'size' | 'type' | null {
  const body = errorBody(err);
  if (!body) return null;
  if (body.status === 413) return 'size';
  if (body.status === 415 || body.code === 'unsupported_type') return 'type';
  return null;
}

/** The data URL of a file (what an image preview may use: the Console's CSP allows `data:` and `self` for images, not `blob:`); null when it cannot be read. */
export function readDataUrl(file: File): Promise<string | null> {
  if (typeof FileReader === 'undefined') return Promise.resolve(null);
  return new Promise(resolve => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

/**
 * The width and height of an image file, read in the browser; null when it cannot be read (a broken image, no browser support). Never uses a
 * `blob:` address (the Console's CSP refuses it for images): `createImageBitmap` where it exists, else the file as a data URL.
 */
export async function readImageSize(file: File, timeoutMs = 4000): Promise<{ width: number; height: number } | null> {
  if (!isImageType(file.type)) return null;
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      const size = bitmap.width > 0 && bitmap.height > 0 ? { width: bitmap.width, height: bitmap.height } : null;
      bitmap.close?.();
      return size;
    } catch {
      return null;
    }
  }
  if (typeof Image === 'undefined') return null;
  const url = await readDataUrl(file);
  if (!url) return null;
  return new Promise(resolve => {
    let done = false;
    const finish = (size: { width: number; height: number } | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(size);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    const image = new Image();
    image.onload = () => finish(image.naturalWidth > 0 && image.naturalHeight > 0 ? { width: image.naturalWidth, height: image.naturalHeight } : null);
    image.onerror = () => finish(null);
    image.src = url;
  });
}

/** `640 × 480`, or '' when unknown. */
export const dimensions = (m: Pick<Media, 'width' | 'height'>) => (m.width && m.height ? `${m.width} × ${m.height}` : '');

/** Whether the usage lists anything. */
export const isUsed = (usage: Usage) => usage.pages.length > 0 || usage.siteFields.length > 0;

/** The files that match a search text in their name or alt text (the pickers search in the browser). */
export function searchMedia(files: readonly Media[], text: string): Media[] {
  const q = text.trim().toLowerCase();
  return q ? files.filter(m => m.name.toLowerCase().includes(q) || m.alt.toLowerCase().includes(q)) : [...files];
}

/** Newest first. */
export const newestFirst = (files: readonly Media[]) => [...files].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

const TYPE_NAMES: Record<string, string> = { 'image/png': 'PNG', 'image/jpeg': 'JPEG', 'image/gif': 'GIF', 'image/webp': 'WebP', 'image/avif': 'AVIF', 'application/pdf': 'PDF' };

/** `PNG, JPEG, PDF` for the accepted content types. */
export const typeNames = (types: readonly string[]) => types.map(type => TYPE_NAMES[type] ?? type).join(', ');

/**
 * The address of the Files page showing a file (its folder open, the file selected): the Console's own prefix is whatever precedes `/x/`
 * in the address of this page, the Files page is the extension `filesystem` with `?path=<folder>&open=<file>`.
 */
export function filesLink(pathname: string, path: string): string {
  const at = pathname.indexOf('/x/');
  const prefix = at >= 0 ? pathname.slice(0, at) : '';
  const cut = path.lastIndexOf('/');
  const folder = cut > 0 ? path.slice(0, cut) : '/';
  return `${prefix}/x/filesystem?path=${encodeURIComponent(folder)}&open=${encodeURIComponent(path)}`;
}
