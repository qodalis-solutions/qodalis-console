// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { chooseOption, fakeConsole, mountExtension, selectedText } from '@qodalis/console-kit/testing';
import { defineExtension, type ConsoleExtension } from '@qodalis/console-kit';
import type { LinkValue } from '../api';
import { form, media, page, siteServer, type Options } from '../test/server';
import { ALL } from '../test/mount';
import FormPicker from './FormPicker';
import LinkPicker from './LinkPicker';
import MediaPicker from './MediaPicker';
import { invalidateSiteData } from './data';
import { addressProblem } from './linkRules';

let unmount: (() => void) | undefined;
function reset() {
  unmount?.();
  unmount = undefined;
  cleanup();
}
// jsdom decodes no images: the size read answers at once (no size)
beforeEach(() => {
  vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error('no decoder')));
});
afterEach(() => {
  vi.unstubAllGlobals();
  reset();
});

/** Mounts `ui` inside a console against the fake site server. */
async function mount(ui: () => ReactNode, options: Options = {}, permissions: string[] = ALL) {
  const site = siteServer(options);
  const fake = fakeConsole('site', { server: site.server, permissions, path: '/' });
  unmount = await mountExtension(defineExtension(() => <>{ui()}</>) as unknown as ConsoleExtension, fake.context);
  return { site, fake };
}

const requests = (site: ReturnType<typeof siteServer>, part: string) => site.calls.filter(c => c.method === 'GET' && c.path.includes(part)).length;
const png = (name = 'new.png') => new File(['x'], name, { type: 'image/png' });

describe('addressProblem', () => {
  it.each(['https://example.com', 'HTTP://x.org/a?b=c#d', 'mailto:a@b.c', 'tel:+123', '/about', '/', '#top', '/a/b'])('accepts %s', url => {
    expect(addressProblem(url)).toBeNull();
  });

  it.each(['example.com', 'ftp://x', 'javascript:alert(1)', 'https://', 'http://', 'mailto:', 'tel:', '//evil.com', '/\\evil', 'https://a b.c', '/a\tb', 'https://a\u007f.c', 'https://x\u0000', ' /a', '/a '])('refuses %j', url => {
    expect(addressProblem(url)).toBe('invalid');
  });

  it('refuses nothing as empty and more than 2000 code points as long', () => {
    expect(addressProblem('')).toBe('empty');
    expect(addressProblem(`/${'a'.repeat(1999)}`)).toBeNull();
    expect(addressProblem(`/${'a'.repeat(2000)}`)).toBe('long');
    expect(addressProblem(`/${'😀'.repeat(1999)}`)).toBeNull();
  });
});

describe('LinkPicker', () => {
  function Host({ initial = null, onValue }: { initial?: LinkValue | null; onValue?: (v: LinkValue | null) => void }) {
    const [value, setValue] = useState<LinkValue | null>(initial);
    return (
      <>
        <LinkPicker siteId="s1" label="Link" value={value} onChange={v => { setValue(v); onValue?.(v); }} />
        <output data-testid="value">{JSON.stringify(value)}</output>
      </>
    );
  }
  const value = () => screen.getByTestId('value').textContent;

  it('emits a page link, drafts included, with a note while the page is not published', async () => {
    await mount(() => <Host />);
    await chooseOption('Type', 'Page');
    expect(value()).toBe('null');
    fireEvent.click(screen.getByRole('combobox', { name: 'Page' }));
    const options = await screen.findAllByRole('option');
    expect(options.map(o => o.textContent)).toEqual(expect.arrayContaining([expect.stringContaining('/about'), expect.stringContaining('/blog')]));
    expect(screen.getByRole('option', { name: /About/ }).textContent).toContain('not published');
    expect(screen.getByRole('option', { name: /Blog/ }).textContent).not.toContain('not published');
    fireEvent.click(screen.getByRole('option', { name: /About/ }));
    await waitFor(() => expect(value()).toBe('{"type":"page","pageId":"p2"}'));
    expect(screen.getByText(/not published yet/)).toBeTruthy();
    fireEvent.click(screen.getByRole('combobox', { name: 'Page' }));
    fireEvent.click(await screen.findByRole('option', { name: /Blog/ }));
    await waitFor(() => expect(value()).toBe('{"type":"page","pageId":"p3"}'));
    expect(screen.queryByText(/not published yet/)).toBeNull();
  });

  it('shows the type and page of the value it is given', async () => {
    await mount(() => <Host initial={{ type: 'page', pageId: 'p3' }} />);
    expect(selectedText('Type')).toEqual(['Page']);
    await waitFor(() => expect(selectedText('Page')).toEqual(['Blog']));
  });

  it('warns about a page that is gone', async () => {
    await mount(() => <Host initial={{ type: 'page', pageId: 'zzz' }} />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/no longer exists/);
  });

  it('checks the address as the user types and emits it as typed', async () => {
    await mount(() => <Host />);
    await chooseOption('Type', 'Address');
    const input = screen.getByRole('textbox', { name: 'Address' });
    fireEvent.change(input, { target: { value: 'example.com' } });
    expect((await screen.findByRole('alert')).textContent).toMatch(/https:\/\//);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(value()).toBe('{"type":"url","url":"example.com"}');
    fireEvent.change(input, { target: { value: 'https://example.com' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(input.getAttribute('aria-invalid')).toBeNull();
    fireEvent.change(input, { target: { value: '//evil.com' } });
    expect(screen.getByRole('alert')).toBeTruthy();
    fireEvent.change(input, { target: { value: `/${'a'.repeat(2000)}` } });
    expect(screen.getByRole('alert').textContent).toMatch(/too long/);
  });

  it('emits null for an empty address and for None', async () => {
    const seen: Array<LinkValue | null> = [];
    await mount(() => <Host initial={{ type: 'url', url: '/a' }} onValue={v => seen.push(v)} />);
    const input = screen.getByRole('textbox', { name: 'Address' }) as HTMLInputElement;
    expect(input.value).toBe('/a');
    fireEvent.change(input, { target: { value: '' } });
    expect(seen.at(-1)).toBeNull();
    expect((screen.getByRole('textbox', { name: 'Address' }) as HTMLInputElement).value).toBe('');
    fireEvent.change(input, { target: { value: '#x' } });
    expect(seen.at(-1)).toEqual({ type: 'url', url: '#x' });
    await chooseOption('Type', 'None');
    expect(seen.at(-1)).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Address' })).toBeNull();
  });

  it('keeps the typed address when the user goes to Page and back', async () => {
    await mount(() => <Host initial={{ type: 'url', url: '/keep' }} />);
    await chooseOption('Type', 'Page');
    expect(value()).toBe('null');
    await chooseOption('Type', 'Address');
    expect(value()).toBe('{"type":"url","url":"/keep"}');
  });

  it('can be disabled', async () => {
    await mount(() => <LinkPicker siteId="s1" label="Link" value={{ type: 'url', url: '/a' }} onChange={() => undefined} disabled />);
    expect((screen.getByRole('textbox', { name: 'Address' }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole('combobox', { name: 'Type' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('FormPicker', () => {
  function Host({ initial = null }: { initial?: string | null }) {
    const [value, setValue] = useState<string | null>(initial);
    return (
      <>
        <FormPicker siteId="s1" label="Form" value={value} onChange={setValue} />
        <output data-testid="value">{String(value)}</output>
      </>
    );
  }

  it('lists the forms with None and clears the value', async () => {
    await mount(() => <Host initial="f1" />, { forms: [form('f1'), form('f2')] });
    await waitFor(() => expect(selectedText('Form')).toEqual(['Form f1']));
    fireEvent.click(screen.getByRole('combobox', { name: 'Form' }));
    expect((await screen.findAllByRole('option')).map(o => o.textContent)).toEqual(['None', 'Form f1', 'Form f2']);
    fireEvent.click(screen.getByRole('option', { name: 'Form f2' }));
    await waitFor(() => expect(screen.getByTestId('value').textContent).toBe('f2'));
    await chooseOption('Form', 'None');
    expect(screen.getByTestId('value').textContent).toBe('null');
  });

  it('says when the site has no forms and points to the Forms tab', async () => {
    await mount(() => <Host />, { forms: [] });
    expect((await screen.findByText(/no forms yet/)).textContent).toMatch(/Forms tab/);
  });

  it('warns about a form that is gone', async () => {
    await mount(() => <Host initial="gone" />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/no longer exists/);
  });
});

describe('MediaPicker', () => {
  function Host({ initial = null, imagesOnly }: { initial?: string | null; imagesOnly?: boolean }) {
    const [value, setValue] = useState<string | null>(initial);
    return (
      <>
        <MediaPicker siteId="s1" label="Image" value={value} onChange={setValue} imagesOnly={imagesOnly} />
        <output data-testid="value">{String(value)}</output>
      </>
    );
  }
  const value = () => screen.getByTestId('value').textContent;
  const open = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Image' }));
    return screen.findByRole('dialog');
  };

  it('shows the chosen file with its name and alt text, and an empty state', async () => {
    await mount(() => <Host initial="m2" />);
    const button = screen.getByRole('button', { name: 'Image' });
    await waitFor(() => expect(button.textContent).toContain('m2.png'));
    expect(button.textContent).toContain('Alt m2');
    expect(button.querySelector('img')?.getAttribute('src')).toBe('/api/qd/site/public/media/m2/m2.png');
    reset();
    await mount(() => <Host />);
    expect(screen.getByRole('button', { name: 'Image' }).textContent).toContain('No file chosen');
  });

  it('chooses a file from the grid with one click, and with the keyboard', async () => {
    await mount(() => <Host />);
    const dialog = await open();
    const grid = await within(dialog).findByRole('list', { name: 'Files' });
    const buttons = within(grid).getAllByRole('button');
    expect(buttons).toHaveLength(2);
    buttons[0].focus();
    fireEvent.keyDown(buttons[0], { key: 'ArrowRight' });
    expect(document.activeElement).toBe(buttons[1]);
    fireEvent.keyDown(buttons[1], { key: 'Home' });
    expect(document.activeElement).toBe(buttons[0]);
    fireEvent.click(within(grid).getByRole('button', { name: /m1\.png/ }));
    await waitFor(() => expect(value()).toBe('m1'));
    expect(screen.queryByRole('dialog')).toBeNull();
    // a native button: Enter and Space activate it, so the grid works from the keyboard
    expect(buttons[0].tagName).toBe('BUTTON');
    expect(buttons[0].getAttribute('type')).toBe('button');
  });

  it('marks the current file, searches by name and alt text, and removes the choice', async () => {
    await mount(() => <Host initial="m1" />, { media: [media('m1', { fileName: 'logo.png', alt: 'Blue logo' }), media('m2', { fileName: 'team.png', alt: 'The crew' })] });
    const dialog = await open();
    await within(dialog).findByRole('list', { name: 'Files' });
    expect(within(dialog).getByRole('button', { name: /logo\.png/ }).getAttribute('aria-pressed')).toBe('true');
    expect(within(dialog).getByRole('button', { name: /team\.png/ }).getAttribute('aria-pressed')).toBe('false');
    fireEvent.change(within(dialog).getByRole('searchbox', { name: 'Search files' }), { target: { value: 'crew' } });
    expect(within(dialog).queryByRole('button', { name: /logo\.png/ })).toBeNull();
    expect(within(dialog).getByRole('button', { name: /team\.png/ })).toBeTruthy();
    fireEvent.change(within(dialog).getByRole('searchbox', { name: 'Search files' }), { target: { value: 'nothing' } });
    expect(within(dialog).getByText('No file matches your search')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    expect(value()).toBe('null');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('offers only images unless imagesOnly is false', async () => {
    const files = [media('m1'), media('m2', { fileName: 'brochure.pdf', contentType: 'application/pdf', width: null, height: null, alt: '' })];
    await mount(() => <Host />, { media: files });
    let dialog = await open();
    await within(dialog).findByRole('list', { name: 'Files' });
    expect(within(dialog).queryByRole('button', { name: /brochure/ })).toBeNull();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    reset();
    await mount(() => <Host imagesOnly={false} />, { media: files });
    dialog = await open();
    expect(await within(dialog).findByRole('button', { name: /brochure\.pdf/ })).toBeTruthy();
  });

  it('says what to do when the site has no files, and hides Upload without site:edit', async () => {
    await mount(() => <Host />, { media: [] }, ['site:read']);
    const dialog = await open();
    expect(await within(dialog).findByText('No files yet')).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: 'Upload new…' })).toBeNull();
  });

  it('uploads inside the picker: alt text first, then the new file is chosen', async () => {
    const { site } = await mount(() => <Host />);
    const dialog = await open();
    await within(dialog).findByRole('list', { name: 'Files' });
    fireEvent.change(within(dialog).getByLabelText('File to upload'), { target: { files: [png()] } });
    const upload = await screen.findByRole('button', { name: 'Upload 1 file' });
    expect((upload as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByRole('textbox', { name: 'Alt text for new.png' }), { target: { value: 'A new picture' } });
    await waitFor(() => expect((upload as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(upload);
    await waitFor(() => expect(value()).toMatch(/^m\d+$/));
    expect(site.state.media.at(-1)?.alt).toBe('A new picture');
    expect(screen.queryByRole('dialog')).toBeNull();
    // the picker's list is fresh: the new file is there the next time
    fireEvent.click(screen.getByRole('button', { name: 'Image' }));
    expect(await screen.findByRole('button', { name: /new\.png/ })).toBeTruthy();
  });

  it('refuses a file of a type the site does not accept, in the dialog', async () => {
    await mount(() => <Host />);
    const dialog = await open();
    await within(dialog).findByRole('list', { name: 'Files' });
    fireEvent.change(within(dialog).getByLabelText('File to upload'), { target: { files: [new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' })] } });
    expect((await screen.findByText(/SVG files are not accepted/)).textContent).toMatch(/scripts/);
    expect((screen.getByRole('button', { name: 'Upload 0 files' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('the shared lists', () => {
  it('load once for several pickers on screen and again after an invalidation', async () => {
    const { site } = await mount(() => (
      <>
        <MediaPicker siteId="s1" label="One" value="m1" onChange={() => undefined} />
        <MediaPicker siteId="s1" label="Two" value="m2" onChange={() => undefined} />
        <FormPicker siteId="s1" label="Form" value={null} onChange={() => undefined} />
        <FormPicker siteId="s1" label="Form two" value={null} onChange={() => undefined} />
      </>
    ));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Two' }).textContent).toContain('m2.png'));
    expect(screen.getByRole('button', { name: 'One' }).textContent).toContain('m1.png');
    await waitFor(() => expect(requests(site, '/forms?')).toBeGreaterThan(0));
    expect(requests(site, '/media?')).toBe(1);
    expect(requests(site, '/forms?')).toBe(1);

    site.state.media.push(media('m9', { fileName: 'fresh.png' }));
    act(() => invalidateSiteData('s1', 'media'));
    await waitFor(() => expect(requests(site, '/media?')).toBe(2));
    expect(requests(site, '/forms?')).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: 'One' }));
    expect(await screen.findByRole('button', { name: /fresh\.png/ })).toBeTruthy();
    expect(requests(site, '/media?')).toBe(2);
  });

  it('keeps the lists of two sites apart', async () => {
    const { site } = await mount(() => (
      <>
        <LinkPicker siteId="s1" label="A" value={{ type: 'page', pageId: 'p2' }} onChange={() => undefined} />
        <LinkPicker siteId="s2" label="B" value={{ type: 'page', pageId: 'p2' }} onChange={() => undefined} />
      </>
    ), { pages: [page('p2', { title: 'About' }), page('q1', { siteId: 's2', title: 'Other' })] });
    await waitFor(() => expect(requests(site, '/sites/s2/pages')).toBe(1));
    expect(requests(site, '/sites/s1/pages')).toBe(1);
  });
});
