// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { fakeConsole, json, mountExtension, chooseOption, selectedText } from '@qodalis/console-kit/testing';
import type { ConsoleExtension } from '@qodalis/console-kit';
import extension from './index';
import { article, comment, contentServer, SOURCE, type Options } from './test/fixtures';

const module = extension as ConsoleExtension;
const ALL = ['content:read', 'content:write', 'content:publish', 'content:sources', 'comments:moderate', 'content:admin'];

let unmount: (() => void) | undefined;
let fake: ReturnType<typeof fakeConsole>;

async function renderPage(path = '/', options: Options = {}, permissions = ALL) {
  const content = contentServer(options);
  fake = fakeConsole('content', { server: content.server, permissions, path });
  unmount = await mountExtension(module, fake.context);
  return content;
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
  vi.restoreAllMocks();
});

const label = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
const posts = (content: Awaited<ReturnType<typeof renderPage>>, suffix: string, method = 'POST') =>
  content.calls.filter(c => c.method === method && c.path.endsWith(suffix));

describe('tabs and permissions', () => {
  it('shows every tab to an admin and only Articles to a reader', async () => {
    await renderPage();
    for (const tab of ['Articles', 'Sources', 'Comments', 'Settings']) expect(await screen.findByRole('tab', { name: new RegExp(tab) })).toBeTruthy();
    unmount?.();
    cleanup();
    await renderPage('/?tab=settings', {}, ['content:read']);
    await screen.findByRole('tab', { name: 'Articles' });
    expect(screen.queryByRole('tab', { name: 'Settings' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Sources' })).toBeNull();
    // ?tab=settings falls back to Articles without content:admin
    expect(screen.getByRole('tab', { name: 'Articles' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByRole('button', { name: 'New article' })).toBeNull();
  });

  it('counts the comments waiting for approval on the tab', async () => {
    await renderPage('/', { comments: [comment('c1'), comment('c2'), comment('c3', { status: 'approved' })] });
    expect(await screen.findByRole('tab', { name: 'Comments (2)' })).toBeTruthy();
  });
});

describe('Articles', () => {
  it('lists the articles with status and kind, and filters through the query', async () => {
    const content = await renderPage();
    expect(await screen.findByText('Title a1')).toBeTruthy();
    expect(screen.getByText('Title a2')).toBeTruthy();
    expect(screen.getAllByText('News link').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('combobox', { name: 'Status' }));
    fireEvent.click(await screen.findByRole('option', { name: /Published/ }));
    await waitFor(() => expect(content.calls.some(c => c.path.includes('/articles?') && c.path.includes('status=published'))).toBe(true));
    await waitFor(() => expect(screen.queryByText('Title a2')).toBeNull());
  });

  it('applies the language and tag filters after typing stops, not on every key', async () => {
    const content = await renderPage();
    await screen.findByText('Title a1');
    const lists = () => content.calls.filter(c => c.path.includes('/articles?')).length;
    const before = lists();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Tag' }), { target: { value: 'e' } });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Tag' }), { target: { value: 'ecb' } });
    expect(lists()).toBe(before);
    await waitFor(() => expect(content.calls.some(c => c.path.includes('tag=ecb'))).toBe(true));
    expect(content.calls.some(c => c.path.includes('tag=e&') || c.path.endsWith('tag=e'))).toBe(false);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Language' }), { target: { value: 'ro' } });
    await waitFor(() => expect(content.calls.some(c => c.path.includes('language=ro'))).toBe(true));
  });

  it('searches the articles after typing stops', async () => {
    const content = await renderPage();
    await screen.findByText('Title a1');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search' }), { target: { value: 'rates' } });
    await waitFor(() => expect(content.calls.some(c => c.path.includes('q=rates'))).toBe(true));
  });

  it('runs a bulk action on the ticked articles', async () => {
    const content = await renderPage();
    await screen.findByText('Title a1');
    fireEvent.click(screen.getByLabelText('Select Title a1'));
    fireEvent.click(screen.getByLabelText('Select Title a2'));
    const bar = screen.getByRole('toolbar', { name: 'Actions for the selected items' });
    expect(within(bar).getByText('2 selected')).toBeTruthy();
    fireEvent.click(within(bar).getByRole('button', { name: 'Archive' }));
    const statsCalls = () => content.calls.filter(c => c.path.endsWith('/stats')).length;
    const statsBefore = statsCalls();
    await waitFor(() => expect(posts(content, '/articles/bulk')[0]?.body).toEqual({ ids: ['a1', 'a2'], action: 'archive' }));
    // The Comments (N) count and the status counts are fetched again
    await waitFor(() => expect(statsCalls()).toBeGreaterThan(statsBefore + 1));
    await waitFor(() => expect(screen.queryByRole('toolbar', { name: 'Actions for the selected items' })).toBeNull());
  });

  it('asks before deleting in bulk', async () => {
    const content = await renderPage();
    await screen.findByText('Title a1');
    fireEvent.click(screen.getByLabelText('Select Title a1'));
    fireEvent.click(within(screen.getByRole('toolbar', { name: 'Actions for the selected items' })).getByRole('button', { name: 'Delete' }));
    expect(posts(content, '/articles/bulk')).toHaveLength(0);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(posts(content, '/articles/bulk')[0]?.body).toEqual({ ids: ['a1'], action: 'delete' }));
  });

  it('offers only the bulk actions the permissions allow', async () => {
    await renderPage('/', {}, ['content:read', 'content:write']);
    await screen.findByText('Title a1');
    fireEvent.click(screen.getByLabelText('Select Title a1'));
    const bar = screen.getByRole('toolbar', { name: 'Actions for the selected items' });
    expect(within(bar).queryByRole('button', { name: 'Publish' })).toBeNull();
    expect(within(bar).queryByRole('button', { name: 'Delete' })).toBeNull();
    expect(within(bar).getByRole('button', { name: 'Hide' })).toBeTruthy();
  });
});

describe('Editor', () => {
  it('creates an article: Save is disabled until the form is valid, then posts the fields', async () => {
    const content = await renderPage('/?article=new');
    await screen.findByTestId('article-editor');
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('submit-reason').textContent).toBe('Fill in: Title');
    fireEvent.blur(label('Title'));
    expect(await screen.findByText('This field is required')).toBeTruthy();
    expect(posts(content, '/articles')).toHaveLength(0);

    fireEvent.change(label('Title'), { target: { value: 'Rates outlook' } });
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByTestId('submit-reason')).toBeNull();
    // Tags are typed (Enter creates one, lowercased) or pasted as a list
    fireEvent.click(screen.getByRole('combobox', { name: 'Tags' }));
    const search = screen.getByRole('combobox', { name: 'Search…' });
    fireEvent.change(search, { target: { value: 'ECB' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    fireEvent.paste(search, { clipboardData: { getData: () => 'Rates; rates, news' } });
    fireEvent.keyDown(search, { key: 'Escape' });
    expect(selectedText('Tags')).toEqual(['ecb', 'rates', 'news']);
    fireEvent.change(label('Body (markdown)'), { target: { value: '# Hi' } });
    fireEvent.click(await screen.findByLabelText('ECB'));
    fireEvent.click(screen.getByRole('button', { name: 'Add a taxonomy' }));
    fireEvent.change(screen.getByLabelText('Taxonomy'), { target: { value: 'countries' } });
    fireEvent.change(screen.getByLabelText('Values, comma separated'), { target: { value: 'MD, RO' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posts(content, '/articles')).toHaveLength(1));
    const body = posts(content, '/articles')[0].body as Record<string, unknown>;
    expect(body).toMatchObject({ kind: 'article', title: 'Rates outlook', body: '# Hi', tags: ['ecb', 'rates', 'news'], authors: [], categories: ['c2'], terms: { countries: ['MD', 'RO'] }, status: 'draft' });
    expect(body).not.toHaveProperty('revision');
    expect(body).not.toHaveProperty('slug');
    // The server's default applies until the person picks a comments mode
    expect(body).not.toHaveProperty('commentsMode');
  });

  it('picks authors from the users plugin and adds an outside name, sending the names as a list', async () => {
    const content = await renderPage('/?article=new', { users: [{ name: 'ana', email: 'ana@x.io' }, { name: 'dan', email: 'dan@x.io' }] });
    await screen.findByTestId('article-editor');
    fireEvent.change(label('Title'), { target: { value: 'T' } });
    await chooseOption('Authors', 'dan');
    const search = screen.getByRole('combobox', { name: 'Search…' });
    fireEvent.change(search, { target: { value: 'Guest, Writer' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    fireEvent.keyDown(search, { key: 'Escape' });
    expect(selectedText('Authors')).toEqual(['dan', 'Guest, Writer']);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posts(content, '/articles')).toHaveLength(1));
    expect(posts(content, '/articles')[0].body).toMatchObject({ authors: ['dan', 'Guest, Writer'] });
  });

  it('still takes author names without the users plugin', async () => {
    await renderPage('/?article=new');
    await screen.findByTestId('article-editor');
    fireEvent.click(screen.getByRole('combobox', { name: 'Authors' }));
    const search = screen.getByRole('combobox', { name: 'Search…' });
    fireEvent.change(search, { target: { value: 'Ana' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(selectedText('Authors')).toEqual(['Ana']);
  });

  it('sends the comments mode once the person picks one', async () => {
    const content = await renderPage('/?article=new');
    await screen.findByTestId('article-editor');
    fireEvent.change(label('Title'), { target: { value: 'T' } });
    await chooseOption('Comments', 'Closed');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posts(content, '/articles')).toHaveLength(1));
    expect(posts(content, '/articles')[0].body).toMatchObject({ commentsMode: 'closed' });
  });

  it('shows a server 400 under the field it names, and in a banner for a field the editor has no input for', async () => {
    let field = 'coverUrl';
    await renderPage('/?article=a1', { onPut: () => json({ error: `bad ${field}`, field }, 400) });
    await screen.findByTestId('article-editor');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const inline = await screen.findByText('bad coverUrl');
    expect(inline.closest('div')?.querySelector('input')).toBe(label('Cover image address'));
    field = 'metaDescription';
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('bad metaDescription')).toBeTruthy();
    field = 'revisionNotes';
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const banner = await screen.findByText('bad revisionNotes');
    expect(banner.tagName).toBe('P');
    expect(banner.closest('label')).toBeNull();
  });

  it('uses the article a save answers with: new revision in the header, no second GET', async () => {
    const content = await renderPage('/?article=a1');
    await screen.findByTestId('article-editor');
    const gets = () => content.calls.filter(c => c.method === 'GET' && c.path.endsWith('/articles/a1')).length;
    const before = gets();
    fireEvent.change(label('Title'), { target: { value: 'Saved title' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('revision 4')).toBeTruthy();
    expect(label('Title').value).toBe('Saved title');
    expect(gets()).toBe(before);
  });

  it('shows the markdown preview beside the text', async () => {
    await renderPage('/?article=a1');
    await screen.findByTestId('article-editor');
    expect(screen.queryByTestId('markdown-preview')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    const preview = await screen.findByTestId('markdown-preview');
    expect(within(preview).getByRole('heading', { name: 'Heading a1' })).toBeTruthy();
    expect(within(preview).getByText('bold').tagName).toBe('STRONG');
  });

  it('renders no raw HTML and no image from another host in the preview', async () => {
    await renderPage('/?article=a1', { articles: [article('a1', { body: '<script>window.__x=1</script>\n\n![logo](https://x.example/l.png)\n\n[home](javascript:alert(1))' })] });
    await screen.findByTestId('article-editor');
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    const preview = await screen.findByTestId('markdown-preview');
    expect(preview.querySelector('script, img')).toBeNull();
    expect(within(preview).getByRole('link', { name: 'logo' }).getAttribute('href')).toBe('https://x.example/l.png');
    expect(preview.querySelector('a[href^="javascript"]')).toBeNull();
  });

  it('saves with the revision the edit started from', async () => {
    const content = await renderPage('/?article=a1');
    await screen.findByTestId('article-editor');
    fireEvent.change(label('Title'), { target: { value: 'New title' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(content.calls.some(c => c.method === 'PUT')).toBe(true));
    expect(content.calls.find(c => c.method === 'PUT')?.body).toMatchObject({ title: 'New title', revision: 3 });
  });

  it('offers Reload or Keep my edits on a stale revision, and keeps the edits on top of the latest', async () => {
    const latest = { revision: 3 };
    const content = await renderPage('/?article=a1', {
      latest,
      onPut: (_id, body) => ((body.revision as number) < latest.revision ? json({ error: 'The article changed', field: 'revision' }, 409) : json(article('a1', { revision: latest.revision + 1 }))),
    });
    await screen.findByTestId('article-editor');
    latest.revision = 5; // someone saved twice since this edit started
    fireEvent.change(label('Title'), { target: { value: 'Mine' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const alert = await screen.findByTestId('stale-revision');
    expect(within(alert).getByRole('button', { name: 'Reload' })).toBeTruthy();
    fireEvent.click(within(alert).getByRole('button', { name: 'Keep my edits' }));
    await waitFor(() => expect(screen.queryByTestId('stale-revision')).toBeNull());
    expect(label('Title').value).toBe('Mine');
    // Saving again goes on top of revision 5
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(content.calls.filter(c => c.method === 'PUT')).toHaveLength(2));
    expect(content.calls.filter(c => c.method === 'PUT')[1].body).toMatchObject({ title: 'Mine', revision: 5 });
  });

  it('Reload drops the edits and shows the latest version', async () => {
    const latest = { revision: 3 };
    await renderPage('/?article=a1', { latest, onPut: () => json({ error: 'The article changed', field: 'revision' }, 409) });
    await screen.findByTestId('article-editor');
    fireEvent.change(label('Title'), { target: { value: 'Mine' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(within(await screen.findByTestId('stale-revision')).getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(label('Title').value).toBe('Title a1'));
  });

  it('marks the slug when it is taken, without the stale-revision prompt', async () => {
    await renderPage('/?article=a1', { onPut: () => json({ error: 'slug taken', field: 'slug' }, 409) });
    await screen.findByTestId('article-editor');
    fireEvent.change(label('Slug'), { target: { value: 'other' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('This slug is taken by another article.')).toBeTruthy();
    expect(screen.queryByTestId('stale-revision')).toBeNull();
  });

  it('lists the revisions, shows one and restores it with content:publish', async () => {
    const content = await renderPage('/?article=a1');
    await screen.findByTestId('article-editor');
    fireEvent.click(screen.getByRole('button', { name: /Revisions/ }));
    const section = await screen.findByRole('region', { name: 'Revisions' });
    expect(await within(section).findByText('#2')).toBeTruthy();
    expect(within(section).getByText('Current')).toBeTruthy();
    // The current revision cannot be restored
    expect(within(section).getAllByRole('button', { name: 'Restore' })).toHaveLength(2);
    fireEvent.click(within(section).getAllByRole('button', { name: 'View' })[1]);
    expect(await screen.findByText('Old title 2')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getAllByRole('button', { name: 'Close' })[0]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(within(section).getAllByRole('button', { name: 'Restore' })[0]);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(posts(content, '/revisions/2/restore')).toHaveLength(1));
    // The restored article is the state: revision 4, no second GET
    expect(await screen.findByText('revision 4')).toBeTruthy();
  });

  it('hides Restore without content:publish, and makes the form read-only without content:write', async () => {
    await renderPage('/?article=a1', {}, ['content:read']);
    await screen.findByTestId('article-editor');
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(label('Title').closest('fieldset')?.disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Revisions/ }));
    await screen.findByText('#2');
    expect(screen.queryByRole('button', { name: 'Restore' })).toBeNull();
  });

  it('schedules: the publish time appears and is required', async () => {
    const content = await renderPage('/?article=new');
    await screen.findByTestId('article-editor');
    fireEvent.change(label('Title'), { target: { value: 'Later' } });
    await chooseOption('Status', 'Scheduled');
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('submit-reason').textContent).toBe('Fill in: Publish at');
    fireEvent.blur(label('Publish at'));
    expect(await screen.findByText('This field is required')).toBeTruthy();
    fireEvent.change(label('Publish at'), { target: { value: '2026-12-20T10:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posts(content, '/articles')).toHaveLength(1));
    expect((posts(content, '/articles')[0].body as { publishAt: string }).publishAt).toBe(new Date('2026-12-20T10:00').toISOString());
  });

  it('keeps Save disabled for a bad slug, a news link without an http(s) address and a taxonomy without a name', async () => {
    const content = await renderPage('/?article=new');
    await screen.findByTestId('article-editor');
    const save = () => screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    fireEvent.change(label('Title'), { target: { value: 'T' } });
    expect(save().disabled).toBe(false);
    fireEvent.change(label('Slug'), { target: { value: 'Bad Slug' } });
    expect(save().disabled).toBe(true);
    expect(screen.getByTestId('submit-reason').textContent).toBe('Fix: Slug');
    fireEvent.blur(label('Slug'));
    expect(await screen.findByText('Use lowercase letters, digits and hyphens only.')).toBeTruthy();
    fireEvent.change(label('Slug'), { target: { value: 'good-slug' } });
    expect(save().disabled).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Add a taxonomy' }));
    fireEvent.change(screen.getByLabelText('Values, comma separated'), { target: { value: 'MD' } });
    expect(save().disabled).toBe(true);
    expect(screen.getByTestId('submit-reason').textContent).toBe('Fix: Taxonomies');
    fireEvent.blur(screen.getByLabelText('Values, comma separated'));
    expect(await screen.findByText('Give every row with values a taxonomy name.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Taxonomy'), { target: { value: 'countries' } });
    expect(save().disabled).toBe(false);

    await chooseOption('Kind', 'News link');
    expect(save().disabled).toBe(true);
    expect(screen.getByTestId('submit-reason').textContent).toBe('Fill in: Link to the story');
    fireEvent.change(label('Link to the story'), { target: { value: 'ftp://x' } });
    expect(screen.getByTestId('submit-reason').textContent).toBe('Fix: Link to the story');
    fireEvent.change(label('Link to the story'), { target: { value: 'https://x.example/s' } });
    expect(save().disabled).toBe(false);
    fireEvent.click(save());
    await waitFor(() => expect(posts(content, '/articles')).toHaveLength(1));
    expect(posts(content, '/articles')[0].body).toMatchObject({ kind: 'link', sourceUrl: 'https://x.example/s', slug: 'good-slug', terms: { countries: ['MD'] } });
  });

  it('a news link asks for its address instead of a body', async () => {
    await renderPage('/?article=a2');
    await screen.findByTestId('article-editor');
    expect(label('Link to the story').value).toBe('https://x.example/story');
    expect(screen.queryByLabelText('Body (markdown)')).toBeNull();
  });

  it('deletes after a confirmation (content:admin)', async () => {
    const content = await renderPage('/?article=a1');
    await screen.findByTestId('article-editor');
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(content.calls.some(c => c.method === 'DELETE' && c.path.endsWith('/articles/a1'))).toBe(true));
  });
});

describe('Sources', () => {
  it('lists the sources, fetches now and shows the result', async () => {
    const content = await renderPage('/?tab=sources');
    expect(await screen.findByText('ECB news')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Fetch now ECB news' }));
    const result = await screen.findByTestId('fetch-result');
    expect(result.textContent).toContain('Items in the feed: 12. New: 3. Skipped (already known): 9.');
    expect(posts(content, '/sources/ecb/fetch')).toHaveLength(1);
  });

  it('shows the error a fetch reports', async () => {
    await renderPage('/?tab=sources', { fetchResult: { fetched: 0, added: 0, skipped: 0, error: 'HTTP 503' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Fetch now ECB news' }));
    expect((await screen.findByTestId('fetch-result')).textContent).toContain('The fetch failed: HTTP 503');
  });

  it('adds a source with the form', async () => {
    const content = await renderPage('/?tab=sources');
    fireEvent.click(await screen.findByRole('button', { name: 'Add a source' }));
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('submit-reason').textContent).toBe('Fill in: Name, Feed address');
    fireEvent.blur(label('Name'));
    expect(await screen.findByText('This field is required')).toBeTruthy();
    fireEvent.change(label('Name'), { target: { value: 'Fed' } });
    fireEvent.change(label('Feed address'), { target: { value: 'ftp://fed.example/feed' } });
    expect(screen.getByTestId('submit-reason').textContent).toBe('Fix: Feed address');
    fireEvent.change(label('Feed address'), { target: { value: 'https://fed.example/feed' } });
    fireEvent.change(label('Fetch every (minutes)'), { target: { value: '0' } });
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('submit-reason').textContent).toBe('Fix: Fetch every (minutes)');
    fireEvent.change(label('Fetch every (minutes)'), { target: { value: '60' } });
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posts(content, '/sources')).toHaveLength(1));
    expect(posts(content, '/sources')[0].body).toMatchObject({ name: 'Fed', feedUrl: 'https://fed.example/feed', enabled: true, requireApproval: true, intervalMinutes: 60, summaryLength: 300 });
  });

  it('edits a source, keeping its fields', async () => {
    const content = await renderPage('/?tab=sources');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit ECB news' }));
    expect(label('Feed address').value).toBe('https://ecb.example/rss');
    fireEvent.change(label('Fetch every (minutes)'), { target: { value: '15' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posts(content, '/sources/ecb', 'PUT')).toHaveLength(1));
    expect(posts(content, '/sources/ecb', 'PUT')[0].body).toMatchObject({ intervalMinutes: 15, terms: { currencies: ['EUR'] }, categories: ['c1'] });
  });
});

describe('Source import options', () => {
  it('saves the new fields and blocks Save while one is invalid', async () => {
    const content = await renderPage('/?tab=sources');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit ECB news' }));
    fireEvent.change(label('Color'), { target: { value: 'red' } });
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('submit-reason').textContent).toBe('Fix: Color');
    fireEvent.change(label('Color'), { target: { value: '#1a73e8' } });
    fireEvent.change(label('Skip items older than (days)'), { target: { value: '0' } });
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(label('Skip items older than (days)'), { target: { value: '30' } });
    fireEvent.change(label('Short name'), { target: { value: 'ECB' } });
    fireEvent.change(label('Website'), { target: { value: 'https://ecb.example' } });
    // the group is chosen or added: typing a new one offers Add
    fireEvent.click(screen.getByRole('combobox', { name: /^Group/ }));
    const groupSearch = screen.getByPlaceholderText('Search…');
    fireEvent.change(groupSearch, { target: { value: 'ecb' } });
    fireEvent.keyDown(groupSearch, { key: 'Enter' });
    fireEvent.change(label('Skip items whose link contains'), { target: { value: '/video/\n/Live' } });
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posts(content, '/sources/ecb', 'PUT')).toHaveLength(1));
    expect(posts(content, '/sources/ecb', 'PUT')[0].body).toMatchObject({
      color: '#1a73e8', maxAgeDays: 30, shortName: 'ECB', website: 'https://ecb.example', group: 'ecb', excludeUrlPatterns: ['/video/', '/Live'],
    });
  });

  it('shows the short name with its colour in the sources list', async () => {
    await renderPage('/?tab=sources', { sources: [{ ...SOURCE, shortName: 'ECB', color: '#1a73e8' }] });
    const badge = await screen.findByTestId('source-badge');
    expect(badge.textContent).toBe('ECB');
    expect((badge as HTMLElement).style.color).not.toBe('');
  });

  it('shows the source badge in the articles list', async () => {
    await renderPage('/', { articles: [article('a1', { status: 'published', sourceId: 'ecb', source: { id: 'ecb', name: 'ECB news', shortName: 'ECB', color: '#1a73e8', website: null } })] });
    const badge = await screen.findByTestId('source-badge');
    expect(badge.textContent).toBe('ECB');
  });
});

describe('Source dialog server errors', () => {
  it('shows a server 400 under the field it names, until the field changes', async () => {
    await renderPage('/?tab=sources', { onSourcePut: () => json({ error: 'Feed not reachable', field: 'feedUrl' }, 400) });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit ECB news' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const inline = await screen.findByText('Feed not reachable');
    expect(inline.closest('div')?.querySelector('input')).toBe(label('Feed address'));
    fireEvent.change(label('Feed address'), { target: { value: 'https://ecb.example/other' } });
    expect(screen.queryByText('Feed not reachable')).toBeNull();
  });
});

describe('Comments', () => {
  const comments = [
    comment('c1', { body: 'Buy now', createdAt: '2026-12-12T10:00:00Z' }),
    comment('c2', { body: 'Reported one', createdAt: '2026-12-13T10:00:00Z', reportCount: 3, reports: [{ reason: 'spam', createdAt: null }] }),
    comment('c3', { body: 'Fine', status: 'approved' }),
  ];

  it('shows the pending queue as the server orders it (sort=reported), and a link to the article', async () => {
    const content = await renderPage('/?tab=comments', { comments });
    const rows = await screen.findAllByTestId('comment');
    expect(rows).toHaveLength(2);
    expect(content.calls.some(c => c.path.includes('/comments?') && c.path.includes('sort=reported') && c.path.includes('status=pending'))).toBe(true);
    expect(within(rows[0]).getByText('Reported one')).toBeTruthy();
    expect(within(rows[0]).getByText('3 reports')).toBeTruthy();
    expect(within(rows[0]).getByText(/^spam/)).toBeTruthy();
    expect(within(rows[1]).getByRole('link', { name: 'On “Title a1”' }).getAttribute('href')).toContain('?article=a1');
  });

  it('moderates one comment and a selection', async () => {
    const content = await renderPage('/?tab=comments', { comments });
    const rows = await screen.findAllByTestId('comment');
    const statsBefore = content.calls.filter(c => c.path.endsWith('/stats')).length;
    fireEvent.click(within(rows[1]).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(content.calls.filter(c => c.path.endsWith('/stats')).length).toBeGreaterThan(statsBefore));
    await waitFor(() => expect(posts(content, '/comments/bulk')[0]?.body).toEqual({ ids: ['c1'], action: 'approve' }));
    fireEvent.click(screen.getByLabelText('Select all'));
    const bar = await screen.findByRole('toolbar', { name: 'Actions for the selected items' });
    fireEvent.click(within(bar).getByRole('button', { name: 'Spam' }));
    await waitFor(() => expect(posts(content, '/comments/bulk').pop()?.body).toEqual({ ids: ['c2', 'c1'], action: 'spam' }));
  });

  it('asks before deleting comments', async () => {
    const content = await renderPage('/?tab=comments', { comments });
    const rows = await screen.findAllByTestId('comment');
    fireEvent.click(within(rows[0]).getByRole('button', { name: 'Delete' }));
    expect(posts(content, '/comments/bulk')).toHaveLength(0);
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(posts(content, '/comments/bulk')[0]?.body).toEqual({ ids: ['c2'], action: 'delete' }));
  });

  it('says when nothing waits for approval', async () => {
    await renderPage('/?tab=comments', { comments: [] });
    expect(await screen.findByText('No comment is waiting for approval.')).toBeTruthy();
  });
});

describe('Settings', () => {
  it('loads the settings and saves the edited ones', async () => {
    const content = await renderPage('/?tab=settings');
    expect(((await screen.findByLabelText('Word filter')) as HTMLTextAreaElement).value).toBe('casino');
    expect(screen.getByRole('switch', { name: 'Allow guests to comment' }).getAttribute('aria-checked')).toBe('false');
    fireEvent.click(screen.getByLabelText('Allow guests to comment'));
    fireEvent.change(screen.getByLabelText('Word filter'), { target: { value: 'casino\nviagra, crypto' } });
    fireEvent.change(screen.getByLabelText('Links allowed in a comment'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posts(content, '/settings', 'PUT')).toHaveLength(1));
    expect(posts(content, '/settings', 'PUT')[0].body).toEqual({
      allowGuests: true, autoApproveUsers: false, wordFilter: ['casino', 'viagra', 'crypto'], maxLinks: 0, guestRateLimitPerHour: 5, editWindowMinutes: 15, reportThreshold: 3, defaultCommentsMode: 'open',
    });
  });

  it('saves the default comments mode chosen in the select', async () => {
    const content = await renderPage('/?tab=settings');
    await screen.findByLabelText('Word filter');
    await chooseOption('Comments of new articles', 'Hidden');
    expect(selectedText('Comments of new articles')).toEqual(['Hidden']);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posts(content, '/settings', 'PUT')).toHaveLength(1));
    expect(posts(content, '/settings', 'PUT')[0].body).toMatchObject({ defaultCommentsMode: 'hidden' });
  });

  it('refuses a number below its minimum', async () => {
    const content = await renderPage('/?tab=settings');
    fireEvent.change(await screen.findByLabelText('Guest comments per hour'), { target: { value: '0' } });
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('submit-reason').textContent).toBe('Fix: Guest comments per hour');
    fireEvent.blur(screen.getByLabelText('Guest comments per hour'));
    expect(await screen.findByText('At least 1')).toBeTruthy();
    expect(posts(content, '/settings', 'PUT')).toHaveLength(0);
  });
});

describe('Pagination on every list', () => {
  const many = <T,>(count: number, make: (i: number) => T) => Array.from({ length: count }, (_, i) => make(i + 1));
  const pageParams = (m: Awaited<ReturnType<typeof renderPage>>, route: string) =>
    m.calls.filter(c => c.method === 'GET' && c.path.split('?')[0].endsWith(route)).map(c => new URLSearchParams(c.path.split('?')[1] ?? ''));

  it('articles: asks for page 1 of 20, pages on the pager and keeps page and size in the URL', async () => {
    const m = await renderPage('/', { articles: many(45, i => article(`a${i}`, { title: `Article ${i}` })) });
    expect(await screen.findByText('Article 1')).toBeTruthy();
    expect(screen.queryByText('Article 21')).toBeNull();
    expect(pageParams(m, '/articles')[0].get('page')).toBe('1');
    expect(pageParams(m, '/articles')[0].get('size')).toBe('20');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Article 21')).toBeTruthy();
    expect(fake.state.path).toBe('/?page=2');
    expect(pageParams(m, '/articles').pop()!.get('page')).toBe('2');
    // The sizes offered are the ones the server accepts (at most 100)
    fireEvent.click(screen.getByRole('combobox', { name: 'Rows per page' }));
    expect(screen.queryByRole('option', { name: '200' })).toBeNull();
    fireEvent.click(await screen.findByRole('option', { name: '50' }));
    await waitFor(() => expect(fake.state.path).toBe('/?size=50'));
    expect(await screen.findByText('Article 45')).toBeTruthy();
  });

  it('articles: a link to page 3 opens page 3, and a changed filter goes back to the first page', async () => {
    const m = await renderPage('/?page=3', { articles: many(45, i => article(`a${i}`, { title: `Article ${i}`, status: i > 40 ? 'published' : 'draft' })) });
    expect(await screen.findByText('Article 41')).toBeTruthy();
    expect(pageParams(m, '/articles')[0].get('page')).toBe('3');
    fireEvent.click(screen.getByRole('combobox', { name: 'Status' }));
    fireEvent.click(await screen.findByRole('option', { name: /Published/ }));
    await waitFor(() => expect(fake.state.path).toBe('/?status=published'));
  });

  it('articles: a page past the end moves back to the last page', async () => {
    await renderPage('/?page=9', { articles: many(45, i => article(`a${i}`, { title: `Article ${i}` })) });
    expect(await screen.findByText('Article 41')).toBeTruthy();
    expect(fake.state.path).toBe('/?page=3');
  });

  it('comments: pages the queue with page and size in the URL', async () => {
    const comments = many(30, i => comment(`c${i}`, { body: `Comment ${i}`, createdAt: `2026-12-12T10:${String(i).padStart(2, '0')}:00Z` }));
    const m = await renderPage('/?tab=comments', { comments });
    expect(await screen.findByText('Comment 1')).toBeTruthy();
    expect(screen.queryByText('Comment 21')).toBeNull();
    expect(pageParams(m, '/comments')[0].get('size')).toBe('20');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Comment 21')).toBeTruthy();
    expect(fake.state.path).toBe('/?tab=comments&page=2');
  });

  it('sources: pages the list', async () => {
    const sources = many(25, i => ({ ...SOURCE, id: `s${i}`, name: `Source ${i}` }));
    const m = await renderPage('/?tab=sources', { sources });
    expect(await screen.findByText('Source 1')).toBeTruthy();
    expect(screen.queryByText('Source 21')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Source 21')).toBeTruthy();
    expect(fake.state.path).toBe('/?tab=sources&page=2');
    expect(pageParams(m, '/sources').some(p => p.get('page') === '2' && p.get('size') === '20')).toBe(true);
  });

  it('revisions: pages the list under the editor with its own page and size in the URL', async () => {
    const revisions = many(25, i => ({ revision: 26 - i, createdAt: '2026-12-10T10:00:00Z', createdBy: 'admin' }));
    const m = await renderPage('/?article=a1', { revisions });
    await screen.findByTestId('article-editor');
    fireEvent.click(screen.getByRole('button', { name: /Revisions/ }));
    const section = await screen.findByRole('region', { name: 'Revisions' });
    expect(await within(section).findByText('#25')).toBeTruthy();
    expect(within(section).queryByText('#5')).toBeNull();
    fireEvent.click(within(section).getByRole('button', { name: 'Next' }));
    expect(await within(section).findByText('#5')).toBeTruthy();
    expect(fake.state.path).toBe('/?article=a1&revpage=2');
    expect(pageParams(m, '/revisions').pop()!.get('page')).toBe('2');
  });

  it('categories: the pickers load every page of 100, then show the whole tree', async () => {
    const categories = many(150, i => ({ id: `c${i}`, parentId: i > 100 ? 'c1' : null, slug: `c${i}`, name: `Category ${String(i).padStart(3, '0')}`, position: i, articleCount: 0 }));
    const m = await renderPage('/?article=new', { categories });
    expect(await screen.findByLabelText('Category 150')).toBeTruthy();
    const pages = pageParams(m, '/categories');
    expect(pages.map(p => [p.get('page'), p.get('size')])).toEqual([['1', '100'], ['2', '100']]);
  });

  it('sources for the article filter: every page too', async () => {
    const sources = many(130, i => ({ ...SOURCE, id: `s${i}`, name: `Source ${i}` }));
    const m = await renderPage('/', { sources });
    await screen.findByText('Title a1');
    await waitFor(() => expect(pageParams(m, '/sources').map(p => p.get('page'))).toEqual(['1', '2']));
  });
});

describe('Taxonomy suggestions in the article editor', () => {
  const rowInputs = () => ({ key: screen.getByLabelText('Taxonomy') as HTMLInputElement, values: screen.getByLabelText('Values, comma separated') as HTMLInputElement });

  it('offers the existing taxonomy keys for the key input', async () => {
    await renderPage('/?article=new', { taxonomies: { countries: ['MD'], currencies: ['EUR'] } });
    fireEvent.click(await screen.findByRole('button', { name: 'Add a taxonomy' }));
    const list = document.getElementById(rowInputs().key.getAttribute('list')!) as HTMLDataListElement;
    await waitFor(() => expect([...list.options].map(o => o.value)).toEqual(['countries', 'currencies']));
  });

  it('suggests the values used under the key, filtered by what is typed after the last comma, and picks one', async () => {
    await renderPage('/?article=new', { taxonomies: { countries: ['MD', 'RO', 'DE', 'MX'] } });
    fireEvent.click(await screen.findByRole('button', { name: 'Add a taxonomy' }));
    fireEvent.change(rowInputs().key, { target: { value: 'countries' } });
    fireEvent.focus(rowInputs().values);
    const all = await screen.findByRole('listbox', { name: 'Suggestions' });
    expect(within(all).getAllByRole('option').map(o => o.textContent)).toEqual(['MD', 'RO', 'DE', 'MX']);
    fireEvent.change(rowInputs().values, { target: { value: 'RO, m' } });
    const filtered = screen.getByRole('listbox', { name: 'Suggestions' });
    expect(within(filtered).getAllByRole('option').map(o => o.textContent)).toEqual(['MD', 'MX']);
    fireEvent.mouseDown(within(filtered).getByRole('button', { name: 'MD' }));
    expect(rowInputs().values.value).toBe('RO, MD, ');
    // MD and RO are chosen already: not offered again
    expect(within(screen.getByRole('listbox', { name: 'Suggestions' })).getAllByRole('option').map(o => o.textContent)).toEqual(['DE', 'MX']);
  });

  it('reads the values beyond the first 100 from the values endpoint, page by page', async () => {
    const values = Array.from({ length: 150 }, (_, i) => `V${String(i).padStart(3, '0')}`);
    const m = await renderPage('/?article=new', { taxonomies: { big: values } });
    fireEvent.click(await screen.findByRole('button', { name: 'Add a taxonomy' }));
    fireEvent.change(rowInputs().key, { target: { value: 'big' } });
    fireEvent.focus(rowInputs().values);
    fireEvent.change(rowInputs().values, { target: { value: 'v14' } });
    await waitFor(() => expect(m.calls.some(c => c.path.includes('/taxonomies/big/values'))).toBe(true));
    await waitFor(() => expect(within(screen.getByRole('listbox', { name: 'Suggestions' })).getAllByRole('option').map(o => o.textContent)).toEqual(
      ['V140', 'V141', 'V142', 'V143', 'V144', 'V145', 'V146', 'V147']));
    // One probe with q (the unfiltered answer shows the server does not filter), then every page of 100
    const asked = m.calls.filter(c => c.path.includes('/taxonomies/big/values')).map(c => new URLSearchParams(c.path.split('?')[1]));
    expect(asked.map(p => [p.get('page'), p.get('size'), p.get('q')])).toEqual([['1', '20', 'v14'], ['1', '100', null], ['2', '100', null]]);
  });

  it('asks a server that filters for the matching values only (q), 20 at a time, without loading the pages', async () => {
    const values = Array.from({ length: 150 }, (_, i) => `V${String(i).padStart(3, '0')}`);
    const m = await renderPage('/?article=new', { taxonomies: { big: values }, taxonomyFilters: true });
    fireEvent.click(await screen.findByRole('button', { name: 'Add a taxonomy' }));
    fireEvent.change(rowInputs().key, { target: { value: 'big' } });
    fireEvent.focus(rowInputs().values);
    fireEvent.change(rowInputs().values, { target: { value: 'v14' } });
    await waitFor(() => expect(within(screen.getByRole('listbox', { name: 'Suggestions' })).getAllByRole('option').map(o => o.textContent)).toEqual(
      ['V140', 'V141', 'V142', 'V143', 'V144', 'V145', 'V146', 'V147']));
    const asked = m.calls.filter(c => c.path.includes('/taxonomies/big/values')).map(c => new URLSearchParams(c.path.split('?')[1]));
    expect(asked).toHaveLength(1);
    expect(asked[0].get('q')).toBe('v14');
    expect(asked[0].get('size')).toBe('20');
  });

  it('offers nothing for an unknown key, and the editor still works when the taxonomies cannot be read', async () => {
    await renderPage('/?article=new', { taxonomiesForbidden: true });
    fireEvent.click(await screen.findByRole('button', { name: 'Add a taxonomy' }));
    fireEvent.change(rowInputs().key, { target: { value: 'nothing' } });
    fireEvent.focus(rowInputs().values);
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});
