// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { chooseOption, fakeConsole, mountExtension, selectedText } from '@qodalis/console-kit/testing';
import { defineExtension, type ConsoleExtension } from '@qodalis/console-kit';
import type { LinkValue } from '../api';
import { form, media, page, site as site1, siteServer, type Options } from '../test/server';
import { ALL } from '../test/mount';
import { fakeFiles, lastPicker, pickedFile } from '../test/fakeFilePicker';
import FormPicker from './FormPicker';
import LinkPicker from './LinkPicker';
import MediaPicker from './MediaPicker';
import { invalidateSiteData } from './data';
import { addressProblem } from './linkRules';

vi.mock('@qodalis/console-kit', async importOriginal => ({ ...(await importOriginal<typeof import('@qodalis/console-kit')>()), FilePicker: (await import('../test/fakeFilePicker')).FakeFilePicker }));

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

  it('opens the Files picker for images, in the site media folder, and links the chosen file', async () => {
    const { site } = await mount(() => <Host />, { sites: [site1('s1', { mediaFolder: '/data/site-media/main' })] });
    fakeFiles.current = [pickedFile('/data/site-media/main/new.png')];
    fireEvent.click(screen.getByRole('button', { name: 'Image' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Pick new.png' }));
    expect(lastPicker.current).toMatchObject({ kind: 'image', startPath: '/data/site-media/main', multiple: false });
    // an image the site has not linked yet needs its alt text
    const dialog = await screen.findByRole('dialog', { name: 'Alt text for new.png' });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Alt text for new.png' }), { target: { value: 'A new picture' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Link file' }));
    await waitFor(() => expect(value()).toMatch(/^m\d+$/));
    expect(site.state.media.at(-1)).toMatchObject({ path: '/data/site-media/main/new.png', alt: 'A new picture' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens in the folder of the file already chosen, else of the newest linked file', async () => {
    await mount(() => <Host initial="m1" />, { media: [media('m1', { path: '/data/a/one.png' }), media('m2', { path: '/data/b/two.png', createdAt: '2027-01-01T00:00:00Z' })] });
    fakeFiles.current = [];
    fireEvent.click(screen.getByRole('button', { name: 'Image' }));
    await screen.findByRole('button', { name: 'Close picker' });
    expect(lastPicker.current).toMatchObject({ startPath: '/data/a', value: ['/data/a/one.png'] });
    fireEvent.click(screen.getByRole('button', { name: 'Close picker' }));
    reset();
    await mount(() => <Host />, { media: [media('m1', { path: '/data/a/one.png' }), media('m2', { path: '/data/b/two.png', createdAt: '2027-01-01T00:00:00Z' })] });
    fireEvent.click(screen.getByRole('button', { name: 'Image' }));
    await screen.findByRole('button', { name: 'Close picker' });
    expect(lastPicker.current?.startPath).toBe('/data/b');
  });

  it('links a file already linked to the same item (no copy) and stores its id', async () => {
    const { site } = await mount(() => <Host />, { media: [media('m1', { path: '/data/a/one.png', name: 'one.png' })] });
    fakeFiles.current = [pickedFile('/data/a/one.png')];
    fireEvent.click(screen.getByRole('button', { name: 'Image' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Pick one.png' }));
    await waitFor(() => expect(value()).toBe('m1'));
    expect(site.state.media).toHaveLength(1);
  });

  it('passes the kind of the field, and imagesOnly false means any file', async () => {
    function Kinds() {
      return (
        <>
          <MediaPicker siteId="s1" label="Font" kind="font" value={null} onChange={() => undefined} />
          <MediaPicker siteId="s1" label="Doc" imagesOnly={false} value={null} onChange={() => undefined} />
        </>
      );
    }
    await mount(() => <Kinds />);
    fakeFiles.current = [];
    fireEvent.click(screen.getByRole('button', { name: 'Font' }));
    await screen.findByRole('button', { name: 'Close picker' });
    expect(lastPicker.current?.kind).toBe('font');
    fireEvent.click(screen.getByRole('button', { name: 'Close picker' }));
    fireEvent.click(screen.getByRole('button', { name: 'Doc' }));
    await waitFor(() => expect(lastPicker.current?.kind).toBe('any'));
  });

  it('shows a file that is gone as missing, with Choose another, and links the other file', async () => {
    await mount(() => <Host initial="m1" />, { media: [media('m1', { status: 'missing', path: '/data/a/one.png' })] });
    const button = screen.getByRole('button', { name: 'Image' });
    await waitFor(() => expect(button.textContent).toContain('no longer exists'));
    expect(button.textContent).toContain('Choose another');
    expect(button.querySelector('img')).toBeNull();
    fakeFiles.current = [pickedFile('/data/a/other.png')];
    fireEvent.click(button);
    fireEvent.click(await screen.findByRole('button', { name: 'Pick other.png' }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Alt text for other.png' }), { target: { value: 'Other' } });
    fireEvent.click(screen.getByRole('button', { name: 'Link file' }));
    await waitFor(() => expect(value()).toMatch(/^m\d+$/));
    expect(value()).not.toBe('m1');
  });

  it('shows the failure of a link in plain words and keeps the value', async () => {
    const { fake } = await mount(() => <Host />, { filesUnavailable: true });
    fakeFiles.current = [pickedFile('/data/a/one.png')];
    fireEvent.click(screen.getByRole('button', { name: 'Image' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Pick one.png' }));
    await waitFor(() => expect(fake.state.notices.at(-1)?.message).toBe('one.png: The Files plugin is not available on this server.'));
    expect(value()).toBe('null');
  });

  it('removes the choice (image variant)', async () => {
    function Logo() {
      const [v, setV] = useState<string | null>('m1');
      return <><MediaPicker variant="image" siteId="s1" label="Logo" value={v} onChange={setV} /><output data-testid="value">{String(v)}</output></>;
    }
    await mount(() => <Logo />);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Logo' }));
    expect(value()).toBe('null');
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

    site.state.media.push(media('m9', { name: 'fresh.png' }));
    act(() => invalidateSiteData('s1', 'media'));
    await waitFor(() => expect(requests(site, '/media?')).toBe(2));
    expect(requests(site, '/forms?')).toBe(1);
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
