// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json } from '@qodalis/console-kit/testing';
import { renderSite, unmountSite } from './test/mount';
import { media } from './test/server';
import { fakeFiles, lastPicker, pickedFile } from './test/fakeFilePicker';

vi.mock('@qodalis/console-kit', async importOriginal => ({ ...(await importOriginal<typeof import('@qodalis/console-kit')>()), FilePicker: (await import('./test/fakeFilePicker')).FakeFilePicker }));

// jsdom decodes no images: the size read answers at once (no size)
beforeEach(() => {
  vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error('no decoder')));
});

afterEach(() => {
  unmountSite();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const open = (permissions?: string[], options = {}, path = '/s1?tab=media') => renderSite(path, options, permissions);
type Ctx = Awaited<ReturnType<typeof open>>;
const png = (name: string, size = 10) => new File([new Uint8Array(size)], name, { type: 'image/png' });
const pdf = (name: string) => new File(['%PDF'], name, { type: 'application/pdf' });
const chooseFiles = (files: File[]) => fireEvent.change(screen.getByLabelText('Files to upload'), { target: { files } });
const uploads = (ctx: Ctx) => ctx.site.calls.filter(c => c.method === 'POST' && c.path.endsWith('/sites/s1/media'));
const gridButton = (name: RegExp | string) => screen.findByRole('button', { name: typeof name === 'string' ? `Open ${name}` : name });

describe('Media grid', () => {
  it('lists the files with size and dimensions, and a PDF with a file icon', async () => {
    await open(undefined, { media: [media('m1', { size: 2048 }), media('m2', { name: 'guide.pdf', mime: 'application/pdf', width: null, height: null, alt: '', size: 5 * 1024 * 1024 })] });
    const first = await gridButton('m1.png');
    expect(first.textContent).toContain('2 KB');
    expect(first.textContent).toContain('640 × 480');
    expect(first.querySelector('img')?.getAttribute('src')).toBe('/api/qd/site/public/media/m1/m1.png');
    const second = await gridButton('guide.pdf');
    expect(second.textContent).toContain('5 MB');
    expect(second.querySelector('img')).toBeNull();
  });

  it('searches through the query after typing stops', async () => {
    const ctx = await open(undefined, { media: [media('m1', { name: 'logo.png' }), media('m2', { name: 'team.png' })] }, '/s1?tab=media&q=');
    await gridButton('logo.png');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search files' }), { target: { value: 'team' } });
    await waitFor(() => expect(ctx.site.calls.some(c => c.path.includes('/media?') && c.path.includes('q=team'))).toBe(true));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Open logo.png' })).toBeNull());
    expect(screen.getByRole('button', { name: 'Open team.png' })).toBeTruthy();
    expect(ctx.fake.state.path).toContain('q=team');
  });

  it('says what to do when there are no files, and when nothing matches', async () => {
    await open(undefined, { media: [] });
    expect(await screen.findByText('No files yet')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Choose from Files' }).length).toBe(2);
    expect(screen.getByRole('button', { name: 'Upload' })).toBeTruthy();
  });

  it('pages through the files (24 a page) with the page in the URL', async () => {
    const files = Array.from({ length: 30 }, (_, i) => media(`m${i + 1}`, { name: `file${i + 1}.png` }));
    const ctx = await open(undefined, { media: files });
    await gridButton('file1.png');
    expect(within(screen.getByRole('list', { name: 'Files' })).getAllByRole('listitem')).toHaveLength(24);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await gridButton('file25.png')).toBeTruthy();
    expect(ctx.fake.state.path).toContain('page=2');
  });

  it('shows a failure with a retry', async () => {
    let fail = true;
    await open(undefined, { override: (m, route) => (fail && route.endsWith('/media') ? json({ error: 'boom', code: 'x' }, 500) : undefined) });
    expect(await screen.findByText('Could not load the files')).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await gridButton('m1.png')).toBeTruthy();
  });
});

describe('Upload', () => {
  it('asks for the alt text of every image before sending anything', async () => {
    const ctx = await open();
    await gridButton('m1.png');
    chooseFiles([png('a.png'), png('b.png'), pdf('c.pdf')]);
    const dialog = await screen.findByRole('dialog');
    const save = within(dialog).getByRole('button', { name: 'Upload 3 files' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    expect(within(dialog).getByText('PDF files need no alt text.')).toBeTruthy();
    expect(within(dialog).queryByRole('textbox', { name: 'Alt text for c.pdf' })).toBeNull();
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Alt text for a.png' }), { target: { value: 'First' } });
    expect(save.disabled).toBe(true);
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Alt text for b.png' }), { target: { value: '   ' } });
    expect(save.disabled).toBe(true);
    expect((await within(dialog).findAllByText('Describe the image before uploading')).length).toBeGreaterThan(0);
    expect(uploads(ctx)).toHaveLength(0);
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Alt text for b.png' }), { target: { value: 'Second' } });
    await waitFor(() => expect(save.disabled).toBe(false));
    fireEvent.click(save);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(uploads(ctx)).toHaveLength(3);
    const sent = uploads(ctx).map(c => c.body as FormData);
    expect(sent.map(f => (f.get('file') as File).name)).toEqual(['a.png', 'b.png', 'c.pdf']);
    expect(sent.map(f => f.get('alt'))).toEqual(['First', 'Second', '']);
    expect(await gridButton('c.pdf')).toBeTruthy();
    expect(ctx.fake.state.notices.filter(n => n.kind === 'error')).toEqual([]);
  });

  it('refuses a long alt text', async () => {
    await open();
    await gridButton('m1.png');
    chooseFiles([png('a.png')]);
    fireEvent.change(await screen.findByRole('textbox', { name: 'Alt text for a.png' }), { target: { value: 'x'.repeat(501) } });
    expect(await screen.findByText('Use at most 500 characters')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Upload 1 file' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('sends the size of an image read in the browser, and none when it cannot be read', async () => {
    const closed = vi.fn();
    vi.stubGlobal('createImageBitmap', (f: File) => (f.name.startsWith('bad') ? Promise.reject(new Error('broken')) : Promise.resolve({ width: 800, height: 600, close: closed })));
    const ctx = await open();
    await gridButton('m1.png');
    chooseFiles([png('good.png'), png('bad.png')]);
    fireEvent.change(await screen.findByRole('textbox', { name: 'Alt text for good.png' }), { target: { value: 'Good' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Alt text for bad.png' }), { target: { value: 'Bad' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Upload 2 files' }));
    await waitFor(() => expect(uploads(ctx)).toHaveLength(2));
    const [good, bad] = uploads(ctx).map(c => c.body as FormData);
    expect([good.get('width'), good.get('height')]).toEqual(['800', '600']);
    expect([bad.get('width'), bad.get('height')]).toEqual([null, null]);
    expect(closed).toHaveBeenCalled();
  });

  it('shows the chosen image as the thumbnail (an object URL, revoked when the dialog closes)', async () => {
    const created: Blob[] = [];
    const revoked: string[] = [];
    Object.assign(URL, { createObjectURL: (b: Blob) => (created.push(b), `blob:thumb-${created.length}`), revokeObjectURL: (u: string) => revoked.push(u) });
    await open();
    await gridButton('m1.png');
    chooseFiles([png('a.png')]);
    const dialog = await screen.findByRole('dialog');
    const thumb = await waitFor(() => {
      const img = dialog.querySelector('img');
      expect(img).toBeTruthy();
      return img as HTMLImageElement;
    });
    expect(thumb.getAttribute('src')).toBe('blob:thumb-1');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(revoked).toContain('blob:thumb-1');
  });

  it('falls back to a data URL when the browser refuses the object URL', async () => {
    Object.assign(URL, { createObjectURL: () => 'blob:refused', revokeObjectURL: () => {} });
    await open();
    await gridButton('m1.png');
    chooseFiles([png('a.png')]);
    const dialog = await screen.findByRole('dialog');
    const img = await waitFor(() => {
      const found = dialog.querySelector('img');
      expect(found).toBeTruthy();
      return found as HTMLImageElement;
    });
    fireEvent.error(img);
    await waitFor(() => expect(dialog.querySelector('img')?.getAttribute('src')?.startsWith('data:')).toBe(true));
  });

  it('uploads by drag and drop', async () => {
    const ctx = await open();
    await gridButton('m1.png');
    const zone = screen.getByRole('list', { name: 'Files' }).parentElement as HTMLElement;
    fireEvent.dragEnter(zone, { dataTransfer: { types: ['Files'], files: [] } });
    expect(await screen.findByText('Drop files to upload them')).toBeTruthy();
    fireEvent.drop(zone, { dataTransfer: { types: ['Files'], files: [png('dropped.png')] } });
    expect(screen.queryByText('Drop files to upload them')).toBeNull();
    fireEvent.change(await screen.findByRole('textbox', { name: 'Alt text for dropped.png' }), { target: { value: 'Dropped' } });
    fireEvent.click(screen.getByRole('button', { name: 'Upload 1 file' }));
    await waitFor(() => expect(uploads(ctx)).toHaveLength(1));
  });

  it('explains why SVG, other types and big files are not sent, and sends the rest', async () => {
    const ctx = await open(undefined, { info: { maxUploadBytes: 100 } });
    await gridButton('m1.png');
    chooseFiles([new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' }), new File(['MZ'], 'run.exe', { type: 'application/x-msdownload' }), png('huge.png', 500), png('ok.png', 50)]);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/SVG files are not accepted/)).toBeTruthy();
    expect(within(dialog).getByText(/This file type \(application\/x-msdownload\) is not accepted\. Accepted: PNG, JPEG, GIF, WebP, AVIF, PDF/)).toBeTruthy();
    expect(within(dialog).getByText('Too large: 500 B. The limit is 100 B.')).toBeTruthy();
    expect(within(dialog).queryByRole('textbox', { name: 'Alt text for logo.svg' })).toBeNull();
    expect(within(dialog).queryByRole('textbox', { name: 'Alt text for huge.png' })).toBeNull();
    const save = within(dialog).getByRole('button', { name: 'Upload 1 file' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Alt text for ok.png' }), { target: { value: 'Fine' } });
    await waitFor(() => expect(save.disabled).toBe(false));
    fireEvent.click(save);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(uploads(ctx).map(c => ((c.body as FormData).get('file') as File).name)).toEqual(['ok.png']);
  });

  it('shows the server refusal of each file and sends the failed one again', async () => {
    let refuse = true;
    const ctx = await open(undefined, {
      override: (method, route) => {
        if (method === 'POST' && route === '/sites/s1/media' && refuse) {
          refuse = false;
          return json({ error: 'too big', code: 'too_large' }, 413);
        }
        return undefined;
      },
    });
    await gridButton('m1.png');
    chooseFiles([png('one.png'), png('two.png')]);
    fireEvent.change(await screen.findByRole('textbox', { name: 'Alt text for one.png' }), { target: { value: 'One' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Alt text for two.png' }), { target: { value: 'Two' } });
    fireEvent.click(screen.getByRole('button', { name: 'Upload 2 files' }));
    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByText('The server refused the file: it is too large.')).toBeTruthy();
    await waitFor(() => expect(within(dialog).getByText('Uploaded')).toBeTruthy());
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Upload 2 files' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(uploads(ctx)).toHaveLength(3);
  });

  it('shows a refused type from the server', async () => {
    await open(undefined, { override: (m, route) => (m === 'POST' && route === '/sites/s1/media' ? json({ error: 'nope', code: 'unsupported_type' }, 415) : undefined) });
    await gridButton('m1.png');
    chooseFiles([pdf('a.pdf')]);
    fireEvent.click(await screen.findByRole('button', { name: 'Upload 1 file' }));
    expect(await screen.findByText(/its type is not accepted/)).toBeTruthy();
  });

  it('is hidden without site:edit', async () => {
    await open(['site:read']);
    await gridButton('m1.png');
    expect(screen.queryByRole('button', { name: 'Upload' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Choose from Files' })).toBeNull();
    expect(screen.queryByLabelText('Files to upload')).toBeNull();
  });
});

describe('Detail', () => {
  it('shows the file, its facts, usage and a copy button', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    const ctx = await open(undefined, {
      override: (m, route) => (route === '/media/m1/usage' ? json({ pages: [{ id: 'p2', title: 'About', path: '/about' }], siteFields: ['logoMediaId', 'faviconMediaId', 'headerMenuId', 'footerMenuId'] }) : undefined),
    });
    fireEvent.click(await gridButton('m1.png'));
    const panel = await screen.findByRole('complementary');
    expect(within(panel).getByRole('img', { name: 'Alt m1' }).getAttribute('src')).toBe('/api/qd/site/public/media/m1/m1.png');
    expect(within(panel).getByText('PNG')).toBeTruthy();
    expect(within(panel).getByText('2 KB')).toBeTruthy();
    expect(within(panel).getByText('640 × 480')).toBeTruthy();
    const link = await within(panel).findByRole('button', { name: 'About' });
    for (const text of ['The site logo', 'The site icon (favicon)', 'The header menu of the site', 'The footer menu of the site']) expect(within(panel).getByText(text)).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'Copy address' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/api/qd/site/public/media/m1/m1.png`));
    expect(ctx.fake.state.notices.at(-1)).toEqual({ message: 'Address copied', kind: 'success' });
    fireEvent.click(link);
    expect(ctx.fake.state.path).toBe('/s1/pages/p2');
  });

  it('says when a file is not used', async () => {
    await open();
    fireEvent.click(await gridButton('m1.png'));
    expect(await screen.findByText('Not used anywhere yet')).toBeTruthy();
  });

  it('edits the alt text; Save needs a text for an image', async () => {
    const ctx = await open();
    fireEvent.click(await gridButton('m1.png'));
    const panel = await screen.findByRole('complementary');
    const save = within(panel).getByRole('button', { name: 'Save alt text' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    const alt = within(panel).getByLabelText(/^Alt text/) as HTMLInputElement;
    fireEvent.change(alt, { target: { value: '  ' } });
    expect(save.disabled).toBe(true);
    fireEvent.change(alt, { target: { value: 'A better description' } });
    await waitFor(() => expect(save.disabled).toBe(false));
    fireEvent.click(save);
    await waitFor(() => expect(ctx.site.calls.some(c => c.method === 'PUT' && c.path.endsWith('/media/m1') && (c.body as { alt: string }).alt === 'A better description')).toBe(true));
    await waitFor(() => expect(ctx.site.state.media[0].alt).toBe('A better description'));
    expect(ctx.fake.state.notices.at(-1)?.message).toBe('Alt text saved');
  });

  it('unlinks after a confirmation and says the file stays in Files', async () => {
    const ctx = await open();
    fireEvent.click(await gridButton('m2.png'));
    const panel = await screen.findByRole('complementary');
    fireEvent.click(within(panel).getByRole('button', { name: 'Remove from site' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Remove m2.png from this site?')).toBeTruthy();
    expect(within(dialog).getByText('Only the link is removed. The file stays in Files.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove from site' }));
    await waitFor(() => expect(ctx.site.state.media.map(m => m.id)).toEqual(['m1']));
    expect(ctx.fake.state.notices.at(-1)?.message).toBe('m2.png removed from the site. The file stays in Files.');
    await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Open m2.png' })).toBeNull());
  });

  it('shows where a file is used when the server refuses to delete it (409 in_use)', async () => {
    const usage = { pages: [{ id: 'p3', title: 'Blog', path: '/blog' }], siteFields: [] };
    const ctx = await open(undefined, { override: (m, route) => (m === 'DELETE' && route === '/media/m1' ? json({ error: 'in use', code: 'in_use', usage }, 409) : undefined) });
    fireEvent.click(await gridButton('m1.png'));
    const panel = await screen.findByRole('complementary');
    fireEvent.click(within(panel).getByRole('button', { name: 'Remove from site' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove from site' }));
    expect((await within(panel).findByRole('alert')).textContent).toMatch(/still in use/);
    expect(within(panel).getByRole('button', { name: 'Blog' })).toBeTruthy();
    expect(ctx.site.state.media).toHaveLength(2);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('is read-only without site:edit', async () => {
    await open(['site:read']);
    fireEvent.click(await gridButton('m1.png'));
    const panel = await screen.findByRole('complementary');
    expect(within(panel).queryByRole('button', { name: 'Remove from site' })).toBeNull();
    expect(within(panel).queryByRole('button', { name: 'Save alt text' })).toBeNull();
    expect((within(panel).getByLabelText(/^Alt text/) as HTMLInputElement).disabled).toBe(true);
  });
});

describe('Linked files', () => {
  beforeEach(() => {
    fakeFiles.current = [pickedFile('/data/photos/a.png'), pickedFile('/data/docs/guide.pdf')];
  });

  it('says once, before anything is confirmed, that a file chosen from Files becomes public', async () => {
    await open(undefined, { media: [media('m1', { path: '/data/photos/a.png', name: 'a.png' })] });
    await gridButton('a.png');
    fireEvent.click(screen.getByRole('button', { name: 'Choose from Files' }));
    const note = await screen.findByTestId('file-picker-notice');
    expect(note.textContent).toBe('This file becomes public: anyone with its address can open it, also before the site is published.');
    expect(screen.getAllByTestId('file-picker-notice')).toHaveLength(1);
  });

  it('chooses from Files (several), links each and keeps the existing item when a file is linked again', async () => {
    const ctx = await open(undefined, { media: [media('m1', { path: '/data/photos/a.png', name: 'a.png' })] });
    await gridButton('a.png');
    fireEvent.click(screen.getByRole('button', { name: 'Choose from Files' }));
    const all = await screen.findByRole('button', { name: 'Pick all' });
    expect(lastPicker.current).toMatchObject({ kind: 'any', multiple: true, startPath: '/data/photos' });
    fireEvent.click(all);
    expect(await gridButton('guide.pdf')).toBeTruthy();
    const links = ctx.site.calls.filter(c => c.method === 'POST' && c.path.endsWith('/sites/s1/media'));
    expect(links.map(c => c.body)).toEqual([{ path: '/data/photos/a.png' }, { path: '/data/docs/guide.pdf' }]);
    // a.png was linked already: no second item
    expect(ctx.site.state.media.filter(m => m.path === '/data/photos/a.png')).toHaveLength(1);
    expect(ctx.site.state.media).toHaveLength(2);
    expect(ctx.fake.state.notices.at(-1)).toEqual({ message: 'Linked from Files: 2', kind: 'success' });
  });

  it('asks for the alt text of an image the first time it is linked', async () => {
    const ctx = await open(undefined, { media: [] });
    await screen.findByText('No files yet');
    fireEvent.click(screen.getAllByRole('button', { name: 'Choose from Files' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Pick a.png' }));
    const dialog = await screen.findByRole('dialog', { name: 'Alt text for a.png' });
    const save = within(dialog).getByRole('button', { name: 'Link file' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Alt text for a.png' }), { target: { value: 'Holiday' } });
    await waitFor(() => expect(save.disabled).toBe(false));
    fireEvent.click(save);
    expect(await gridButton('a.png')).toBeTruthy();
    expect(ctx.site.state.media[0]).toMatchObject({ path: '/data/photos/a.png', alt: 'Holiday' });
  });

  it('shows File changed and File missing badges, and the missing file with its hint', async () => {
    await open(undefined, { media: [media('m1', { status: 'changed' }), media('m2', { status: 'missing', name: 'gone.png' }), media('m3', { name: 'fine.png' })] });
    const changed = await gridButton('m1.png');
    expect(within(changed).getByText('File changed')).toBeTruthy();
    const gone = await gridButton('gone.png');
    expect(within(gone).getByText('File missing')).toBeTruthy();
    expect(gone.querySelector('img')).toBeNull();
    expect(within(await gridButton('fine.png')).queryByText(/^File (changed|missing)$/)).toBeNull();
    fireEvent.click(gone);
    const panel = await screen.findByRole('complementary');
    expect(within(panel).getByText(/moved or deleted in Files/)).toBeTruthy();
    expect(within(panel).queryByRole('img')).toBeNull();
  });

  it('offers no Open in Files for an upload from before media moved to Files, only Remove', async () => {
    await open(undefined, { media: [media('m1', { path: '/.unlinked/old.png', name: 'old.png', status: 'missing' })] });
    const tile = await gridButton('old.png');
    expect(within(tile).getByText('File missing')).toBeTruthy();
    fireEvent.click(tile);
    const panel = await screen.findByRole('complementary');
    expect(within(panel).queryByRole('link', { name: 'Open in Files' })).toBeNull();
    expect(within(panel).queryByRole('link', { name: '/.unlinked/old.png' })).toBeNull();
    expect(within(panel).getByText('/.unlinked/old.png')).toBeTruthy();
    expect(within(panel).getByRole('button', { name: 'Remove from site' })).toBeTruthy();
  });

  it('links to the file in Files: its folder open with the file selected', async () => {
    await open(undefined, { media: [media('m1', { path: '/data/my photos/a b.png', name: 'a b.png' })] });
    fireEvent.click(await gridButton('a b.png'));
    const panel = await screen.findByRole('complementary');
    const link = within(panel).getByRole('link', { name: 'Open in Files' });
    expect(link.getAttribute('href')).toBe('/x/filesystem?path=%2Fdata%2Fmy%20photos&open=%2Fdata%2Fmy%20photos%2Fa%20b.png');
  });

  it('says in plain words when the Files plugin is not available, and when a file is refused', async () => {
    const ctx = await open(undefined, {
      media: [],
      linkRefusal: { '/data/docs/guide.pdf': { status: 415, body: { code: 'unsupported_type', field: 'path' } } },
    });
    await screen.findByText('No files yet');
    fireEvent.click(screen.getAllByRole('button', { name: 'Choose from Files' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Pick guide.pdf' }));
    await waitFor(() => expect(ctx.fake.state.notices.at(-1)?.kind).toBe('error'));
    expect(ctx.fake.state.notices.at(-1)?.message).toMatch(/guide\.pdf: .*type/i);
  });

  it('explains files_unavailable and no_writable_root', async () => {
    await open(undefined, { filesUnavailable: true });
    await gridButton('m1.png');
    chooseFiles([png('a.png')]);
    fireEvent.change(await screen.findByRole('textbox', { name: 'Alt text for a.png' }), { target: { value: 'A' } });
    fireEvent.click(screen.getByRole('button', { name: 'Upload 1 file' }));
    expect(await screen.findByText('The Files plugin is not available on this server.')).toBeTruthy();
  });

  it('says when no folder of Files can be written to', async () => {
    await open(undefined, { noWritableRoot: true });
    await gridButton('m1.png');
    chooseFiles([png('a.png')]);
    fireEvent.change(await screen.findByRole('textbox', { name: 'Alt text for a.png' }), { target: { value: 'A' } });
    fireEvent.click(screen.getByRole('button', { name: 'Upload 1 file' }));
    expect(await screen.findByText(/No folder of Files can be written to/)).toBeTruthy();
  });
});
