// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderSite, unmountSite } from './test/mount';
import { media } from './test/server';

vi.mock('@qodalis/console-kit', async importOriginal => ({ ...(await importOriginal<typeof import('@qodalis/console-kit')>()), FilePicker: (await import('./test/fakeFilePicker')).FakeFilePicker }));

beforeEach(() => {
  vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error('no decoder')));
});
afterEach(() => {
  unmountSite();
  vi.unstubAllGlobals();
});

const open = (options = {}) => renderSite('/s1?tab=media', options);
const png = (name: string) => new File([new Uint8Array(10)], name, { type: 'image/png' });

describe('Decorative picture', () => {
  it('in the detail: ticking it empties and disables the alt text, saves { alt: "", decorative: true } and needs no alt', async () => {
    const ctx = await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Open m1.png' }));
    const panel = await screen.findByRole('complementary');
    const alt = within(panel).getByLabelText(/^Alt text/) as HTMLInputElement;
    const box = within(panel).getByLabelText(/^Decorative picture/) as HTMLInputElement;
    const save = within(panel).getByRole('button', { name: 'Save alt text' }) as HTMLButtonElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    expect(alt.value).toBe('');
    expect(alt.disabled).toBe(true);
    await waitFor(() => expect(save.disabled).toBe(false));
    fireEvent.click(save);
    await waitFor(() => expect(ctx.site.calls.some(c => c.method === 'PUT' && c.path.endsWith('/media/m1') && JSON.stringify(c.body) === JSON.stringify({ alt: '', decorative: true }))).toBe(true));
  });

  it('in the detail: a decorative picture opens ticked with the alt text off, and unticking it asks for an alt text again', async () => {
    await open({ media: [media('m1', { alt: '', decorative: true })] });
    fireEvent.click(await screen.findByRole('button', { name: 'Open m1.png' }));
    const panel = await screen.findByRole('complementary');
    const box = within(panel).getByLabelText(/^Decorative picture/) as HTMLInputElement;
    const alt = within(panel).getByLabelText(/^Alt text/) as HTMLInputElement;
    expect(box.checked).toBe(true);
    expect(alt.disabled).toBe(true);
    fireEvent.click(box);
    expect(alt.disabled).toBe(false);
    expect((within(panel).getByRole('button', { name: 'Save alt text' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(alt, { target: { value: 'A harbour' } });
    await waitFor(() => expect((within(panel).getByRole('button', { name: 'Save alt text' }) as HTMLButtonElement).disabled).toBe(false));
  });

  it('on upload: each image can be decorative, which needs no alt text and sends decorative with an empty alt', async () => {
    const ctx = await open();
    await screen.findByRole('button', { name: 'Open m1.png' });
    fireEvent.change(screen.getByLabelText('Files to upload'), { target: { files: [png('a.png'), png('b.png')] } });
    const dialog = await screen.findByRole('dialog');
    const save = within(dialog).getByRole('button', { name: 'Upload 2 files' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Alt text for a.png' }), { target: { value: 'First' } });
    fireEvent.click(within(dialog).getByLabelText('b.png is a decorative picture'));
    expect((within(dialog).getByRole('textbox', { name: 'Alt text for b.png' }) as HTMLInputElement).disabled).toBe(true);
    await waitFor(() => expect(save.disabled).toBe(false));
    fireEvent.click(save);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const sent = ctx.site.calls.filter(c => c.method === 'POST' && c.path.endsWith('/sites/s1/media')).map(c => c.body as FormData);
    expect(sent.map(f => [f.get('alt'), f.get('decorative')])).toEqual([['First', null], ['', 'true']]);
  });
});
