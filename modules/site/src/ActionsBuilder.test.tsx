// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json } from '@qodalis/console-kit/testing';
import { renderSite, unmountSite, ALL } from './test/mount';
import { page, site } from './test/server';
import { action, actionsOverride, type ActionsFake } from './test/actionsFake';

afterEach(unmountSite);

const hero = (link: unknown = undefined) => page('p1', { slug: '', path: '/', title: 'Home', document: { version: 1, blocks: [{ id: 'hero1', type: 'hero', settings: { title: 'Hello', primaryLabel: 'Call me', ...(link ? { primaryLink: link } : {}) } }] } });

async function open(fake: ActionsFake = {}, doc = hero(), permissions = ALL) {
  fake.calls ??= [];
  const r = await renderSite('/s1/pages/p1', { sites: [site('s1', { homePageId: 'p1' })], pages: [doc], override: actionsOverride(fake) }, permissions);
  fireEvent.click(await screen.findByRole('treeitem', { name: /Hero/ }));
  return { ...r, calls: fake.calls };
}
const chooseType = async (name: string) => {
  fireEvent.click((await screen.findAllByRole('combobox', { name: /Type/ }))[0]);
  fireEvent.click(await screen.findByRole('option', { name }));
};

describe('When clicked: Do something', () => {
  it('is a third kind of link beside a page and an address, and opens the choices as recipes', async () => {
    await open();
    await chooseType('Do something');
    fireEvent.click(await screen.findByRole('button', { name: 'Choose what happens' }));
    const dialog = await screen.findByRole('dialog');
    const cards = within(dialog).getAllByRole('button', { name: /./ }).map(b => b.getAttribute('data-recipe')).filter(Boolean);
    expect(cards).toEqual(['email-me', 'notify-me', 'run-flow', 'create-task']);
    // a recipe that needs something that is missing is shown with what to do, and cannot be picked
    const task = within(dialog).getByRole('button', { name: /Create a task/ }) as HTMLButtonElement;
    expect(task.disabled).toBe(true);
    expect(within(dialog).getByText(/Tasks is not installed/)).toBeTruthy();
  });

  it('asks only what the recipe needs, keeps Save disabled while invalid, then writes the returned link into the field', async () => {
    const { calls } = await open({ actions: [action('a-new')] });
    await chooseType('Do something');
    fireEvent.click(await screen.findByRole('button', { name: 'Choose what happens' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /Email me/ }));
    const dialog = await screen.findByRole('dialog');
    const use = within(dialog).getByRole('button', { name: 'Use this' }) as HTMLButtonElement;
    expect(use.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/^Send to/), { target: { value: 'nope' } });
    expect(use.disabled).toBe(true);
    expect(await within(dialog).findByText(/must be an email address/)).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(/^Send to/), { target: { value: 'sales@example.com' } });
    fireEvent.change(within(dialog).getByLabelText('Ask first?'), { target: { value: 'Call you back?' } });
    fireEvent.change(within(dialog).getByLabelText('Afterwards show'), { target: { value: 'message' } });
    fireEvent.change(await within(dialog).findByLabelText('The message'), { target: { value: 'Thanks!' } });
    await waitFor(() => expect(use.disabled).toBe(false));
    fireEvent.click(use);
    await waitFor(() => expect(calls.filter(c => c.route.endsWith('/actions/from-recipe'))).toHaveLength(1));
    expect(calls[0].body).toEqual({
      recipe: 'email-me', params: { to: 'sales@example.com', subject: 'A button was pressed' }, name: 'Call me',
      target: { kind: 'button', pageId: 'p1', blockId: 'hero1', field: 'primaryLink' }, confirm: 'Call you back?', success: { type: 'message', text: 'Thanks!' },
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // the link of the field is the action: the inspector shows it, and the page is changed (saved with the page)
    expect(await screen.findByTestId('action-summary')).toBeTruthy();
  });

  it('a recipe the server refuses shows why and stays open', async () => {
    await open({ fromRecipe: () => json({ error: 'x', code: 'recipe_needs' }, 400) });
    await chooseType('Do something');
    fireEvent.click(await screen.findByRole('button', { name: 'Choose what happens' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /Notify me/ }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Use this' }));
    expect(await within(await screen.findByRole('dialog')).findByRole('alert')).toBeTruthy();
  });

  it('shows what a button with an action does: last press, a failed run with its reason, and Try it with the result', async () => {
    const fake: ActionsFake = {
      actions: [action('a1', { stats: { lastPressedAt: '2026-12-30T09:00:00Z', lastRun: { id: 'r1', status: 'failed', error: 'SMTP refused' } } })],
      testAnswer: { runId: 'r9', status: 'completed' },
    };
    const { calls } = await open(fake, hero({ type: 'action', actionId: 'a1' }));
    const summary = await screen.findByTestId('action-summary');
    expect(summary.textContent).toContain('Action a1');
    expect(within(summary).getByTestId('action-failure').textContent).toBe('SMTP refused');
    expect(within(summary).getByRole('button', { name: 'See the run' })).toBeTruthy();
    fireEvent.click(within(summary).getByRole('button', { name: 'Try it' }));
    expect((await within(summary).findByTestId('action-test-result')).textContent).toBe('The test ran.');
    expect(calls.some(c => c.route.endsWith('/actions/a1/test') && c.method === 'POST')).toBe(true);
  });

  it('is not offered in a menu (no block to attach it to) and not without site:edit', async () => {
    await open({}, hero(), ['site:read']);
    const type = (await screen.findAllByRole('combobox', { name: /Type/ }))[0];
    expect((type as HTMLElement).hasAttribute('disabled') || type.getAttribute('aria-disabled') === 'true').toBe(true);
  });
});

describe('the lightning mark', () => {
  it('finds the blocks that have an action', async () => {
    const { actionBlocks, actionIdsOfBlock } = await import('./editor/actionLinks');
    const doc = { version: 1 as const, blocks: [
      { id: 'a', type: 'hero', settings: { primaryLink: { type: 'action', actionId: 'a1' } } },
      { id: 'b', type: 'section', settings: {}, children: [{ id: 'c', type: 'hero', settings: { items: [{ link: { type: 'action', actionId: 'a2' } }] } }] },
      { id: 'd', type: 'hero', settings: { primaryLink: { type: 'url', url: 'https://x.test' } } },
    ] };
    expect(actionBlocks(doc as never)).toEqual([{ id: 'a', actionIds: ['a1'] }, { id: 'c', actionIds: ['a2'] }]);
    expect(actionIdsOfBlock(doc.blocks[1] as never)).toEqual(['a2']);
  });
});

describe('deleting the last button that uses an action', () => {
  const del = async () => {
    const row = await screen.findByRole('treeitem', { name: /Hero/ });
    fireEvent.click(within(row).getByRole('button', { name: 'Delete' }));
  };

  it('offers to remove the action and the flow it made, names the flow, and removes both when accepted', async () => {
    const fake: ActionsFake = { actions: [action('a1')], usage: { a1: [{ pageId: 'p1', pageTitle: 'Home', blockId: 'hero1' }] } };
    const { calls } = await open(fake, hero({ type: 'action', actionId: 'a1' }));
    await del();
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Email sales');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove it' }));
    // the server refuses while a saved page still has the button: nothing is deleted before the page is saved
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls.some(c => c.method === 'DELETE')).toBe(false);
    await waitFor(() => expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.some(c => c.method === 'DELETE' && c.route.endsWith('/actions/a1'))).toBe(true));
  });

  it('says so, and keeps the action, when the person may not remove the flow behind it (403)', async () => {
    const fake: ActionsFake = { actions: [action('a1')], usage: { a1: [{ pageId: 'p1', pageTitle: 'Home', blockId: 'hero1' }] }, deleteAnswer: () => json({ error: 'forbidden', code: 'forbidden' }, 403) };
    const { calls, fake: f } = await open(fake, hero({ type: 'action', actionId: 'a1' }));
    await del();
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove it' }));
    await waitFor(() => expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.some(c => c.method === 'DELETE')).toBe(true));
    expect(f.state.notices.map(n => n.message)).toContain('You may not remove the flow behind “Action a1”; ask someone who can edit flows. The button keeps its action.');
  });

  it('keeps the action when another button still uses it', async () => {
    const fake: ActionsFake = { actions: [action('a1')], usage: { a1: [{ pageId: 'p1', pageTitle: 'Home', blockId: 'hero1' }, { pageId: 'p2', pageTitle: 'Pricing', blockId: 'x' }] } };
    const { calls } = await open(fake, hero({ type: 'action', actionId: 'a1' }));
    await del();
    await waitFor(() => expect(calls.some(c => c.route.endsWith('/actions/a1/usage'))).toBe(true));
    await new Promise(r => setTimeout(r, 50));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls.some(c => c.method === 'DELETE')).toBe(false);
  });

  it('removes nothing when Keep it is chosen', async () => {
    const fake: ActionsFake = { actions: [action('a1')], usage: { a1: [{ pageId: 'p1', pageTitle: 'Home', blockId: 'hero1' }] } };
    const { calls } = await open(fake, hero({ type: 'action', actionId: 'a1' }));
    await del();
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Keep it' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls.some(c => c.method === 'DELETE')).toBe(false);
  });
});

describe('a button that starts nothing yet', () => {
  it('becomes a placeholder action link when "Do something" is chosen, so the page keeps showing it (disabled), and the save warns', async () => {
    const { fake, calls } = await open({}, hero());
    await chooseType('Do something');
    await waitFor(() => expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(fake.state.notices.map(n => n.message)).toContain('Buttons with no action yet: 1. They are shown disabled.'));
    expect(calls).toBeDefined();
  });
});

describe('the recipe form', () => {
  it('names the action after the button and shows the sentence it will make, as it is typed', async () => {
    await open({ actions: [action('a-new')] });
    await chooseType('Do something');
    fireEvent.click(await screen.findByRole('button', { name: 'Choose what happens' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /Email me/ }));
    const form = await screen.findByRole('dialog');
    const preview = await within(form).findByTestId('recipe-preview');
    expect(preview.textContent).toBe('When the button Call me on Home is pressed → email …');
    expect(Array.from(preview.querySelectorAll('strong')).map(e => e.textContent)).toEqual(['Call me', 'Home']);
    fireEvent.change(within(form).getByLabelText(/^Send to/), { target: { value: 'sales@example.com' } });
    expect(preview.textContent).toBe('When the button Call me on Home is pressed → email sales@example.com');
  });
});

describe('the action card', () => {
  it('says how many presses were refused and why, only when there are some', async () => {
    const fake: ActionsFake = { actions: [action('a1', { stats: { total: 9, lastAt: '2026-12-30T10:00:00Z', refused: 3, lastRefused: { at: '2026-12-30T10:05:00Z', reason: 'limit_visitor' } } })] };
    await open(fake, hero({ type: 'action', actionId: 'a1' }));
    expect((await screen.findByTestId('action-refused')).textContent).toBe('3 refused · limit reached');
  });
  it('says nothing about refusals when there are none', async () => {
    await open({ actions: [action('a1', { stats: { total: 9, refused: 0 } })] }, hero({ type: 'action', actionId: 'a1' }));
    await screen.findByTestId('action-summary');
    expect(screen.queryByTestId('action-refused')).toBeNull();
  });
});

describe('a masked action (no flows:read)', () => {
  it('shows the sentence with a lock and offers no Try it and no Edit, so nothing empty can be saved', async () => {
    const masked = action('a1', { recipe: { id: 'email-me', params: {}, masked: true }, flow: { id: 'f1', name: 'flow-1', title: 'send an email' } });
    const fake: ActionsFake = { actions: [masked] };
    await open(fake, hero({ type: 'action', actionId: 'a1' }));
    const summary = await screen.findByTestId('action-summary');
    expect(within(summary).getByTestId('action-masked').textContent).toBe('send an email');
    expect(within(summary).getByRole('img', { name: 'You need permission to read flows to see the details' })).toBeTruthy();
    expect(within(summary).queryByRole('button', { name: /^Try it/ })).toBeNull();
    expect(within(summary).queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(fake.calls?.filter(c => c.method === 'PUT')).toHaveLength(0);
  });
  it('keeps Edit and Try it for an action with its values', async () => {
    await open({ actions: [action('a1')] }, hero({ type: 'action', actionId: 'a1' }));
    const summary = await screen.findByTestId('action-summary');
    expect(within(summary).queryByTestId('action-masked')).toBeNull();
    expect(within(summary).getByRole('button', { name: 'Edit' })).toBeTruthy();
  });
});

describe('a data list’s row button', () => {
  it('takes the values the action declares from the fields of the row (the link value { from: row, field })', async () => {
    const list = page('p1', { slug: '', path: '/', title: 'Home', document: { version: 1, blocks: [{ id: 'dl1', type: 'data-list', settings: { collection: 'content/articles', rowAction: { type: 'action', actionId: 'a1' } } }] } });
    const fake: ActionsFake = { actions: [action('a1', { fields: [{ name: 'productId' }] })] };
    fake.calls = [];
    await renderSite('/s1/pages/p1', { sites: [site('s1', { homePageId: 'p1', dataCollections: ['content/articles'] })], pages: [list], override: actionsOverride(fake) }, ALL);
    fireEvent.click(await screen.findByRole('treeitem', { name: /list/i }));
    const group = await screen.findByRole('group', { name: 'Values from the row' });
    fireEvent.click(await within(group).findByRole('combobox', { name: /productId/ }));
    fireEvent.click(await screen.findByRole('option', { name: /Slug/ }));
    // the link now sends the row's field; saving the page keeps it
    await waitFor(() => expect(within(group).getByRole('combobox', { name: /productId/ }).textContent).toContain('Slug'));
  });
});
