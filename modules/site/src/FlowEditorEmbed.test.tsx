// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderSite, unmountSite, ALL } from './test/mount';
import { page, site, flow } from './test/server';
import { action, actionsOverride, automation, recipe } from './test/actionsFake';
import { savedFlowOf } from './FlowEditorDialog';

afterEach(unmountSite);

const FLOWS = [...ALL, 'flows:read', 'flows:edit', 'flows:publish', 'flows:run'];

const post = (source: Window | null, data: unknown, origin = window.location.origin) => {
  act(() => {
    window.dispatchEvent(new MessageEvent('message', { data, origin, source }));
  });
};

describe('savedFlowOf', () => {
  it('reads the flow of a qd:flow-saved message', () => {
    expect(savedFlowOf({ type: 'qd:flow-saved', id: 'f1', name: 'flow-1' })).toEqual({ id: 'f1', name: 'flow-1' });
    expect(savedFlowOf({ type: 'qd:flow-saved', id: 'f1' })).toEqual({ id: 'f1', name: 'f1' });
    expect(savedFlowOf({ type: 'qd:flow-closed' })).toBeNull();
    expect(savedFlowOf({ type: 'qd:flow-saved', id: 7 })).toBeNull();
    expect(savedFlowOf({ type: 'qd:flow-saved', id: '' })).toBeNull();
  });
});

describe('the Flows tab: Edit of a flow that is not a recipe opens the editor over the page', () => {
  const open = (flows: object | null = { items: [] }) =>
    renderSite('/s1?tab=flows', { flows: flows ?? undefined, override: actionsOverride({ automations: [automation('x1', { kind: 'event', recipe: null, editable: 'flow', flow: { id: 'n7', name: 'custom', title: 'My own flow' }, when: { kind: 'event', label: 'The site is published', event: 'site:published' }, then: { text: 'My own flow' }, usedBy: [] })], actions: [action('a1')] }) }, FLOWS);

  it('frames /x/flows/<id>/edit?embed=1, ignores other windows and closes on Done', async () => {
    await open();
    const row = ((await screen.findAllByText('When the site is published'))[0]).closest('tr') as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: 'Edit' }));
    const frame = (await screen.findByTitle('Flow editor')) as HTMLIFrameElement;
    expect(frame.getAttribute('src')).toBe('/x/flows/n7/edit?embed=1');
    post(window, { type: 'qd:flow-closed' });
    expect(screen.queryByTitle('Flow editor')).toBeTruthy();
    post(frame.contentWindow, { type: 'qd:flow-closed' });
    await waitFor(() => expect(screen.queryByTitle('Flow editor')).toBeNull());
  });
});

describe('Run one of my flows: Create a new flow', () => {
  const hero = page('p1', { slug: '', path: '/', title: 'Home', document: { version: 1, blocks: [{ id: 'hero1', type: 'hero', settings: { title: 'Hello', primaryLabel: 'Go' } }] } });

  it('opens the editor over the dialog and chooses the flow it creates', async () => {
    await renderSite('/s1/pages/p1', { sites: [site('s1', { homePageId: 'p1' })], pages: [hero], flows: { items: [flow('n1', { name: 'old', title: 'Old flow' })] }, override: actionsOverride({ actions: [], recipes: [recipe('run-flow', { label: 'Run one of my flows', fields: [{ name: 'flow', label: 'Flow', type: 'flow', required: true }] })] }) }, FLOWS);
    fireEvent.click(await screen.findByRole('treeitem', { name: /Hero/ }));
    fireEvent.click((await screen.findAllByRole('combobox', { name: /Type/ }))[0]);
    fireEvent.click(await screen.findByRole('option', { name: 'Do something' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Choose what happens' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /Run one of my flows/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Create a new flow' }));
    const frame = (await screen.findByTitle('Flow editor')) as HTMLIFrameElement;
    expect(frame.getAttribute('src')).toBe('/x/flows/new?embed=1');
    post(frame.contentWindow, { type: 'qd:flow-saved', id: 'n1', name: 'old' });
    await waitFor(() => expect((within(screen.getAllByRole('dialog')[0]).getByLabelText(/Flow/) as HTMLSelectElement).value).toBe('n1'));
    post(frame.contentWindow, { type: 'qd:flow-closed' });
    await waitFor(() => expect(screen.queryByTitle('Flow editor')).toBeNull());
  });

  it('keeps the link to the Flows page when the editor cannot open over the page (no flows:edit)', async () => {
    await renderSite('/s1/pages/p1', { sites: [site('s1', { homePageId: 'p1' })], pages: [hero], flows: { items: [] }, override: actionsOverride({ actions: [], recipes: [recipe('run-flow', { label: 'Run one of my flows', fields: [{ name: 'flow', label: 'Flow', type: 'flow', required: true }] })] }) }, [...ALL, 'flows:read']);
    fireEvent.click(await screen.findByRole('treeitem', { name: /Hero/ }));
    fireEvent.click((await screen.findAllByRole('combobox', { name: /Type/ }))[0]);
    fireEvent.click(await screen.findByRole('option', { name: 'Do something' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Choose what happens' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /Run one of my flows/ }));
    const dialog = await screen.findByRole('dialog');
    const link = await within(dialog).findByRole('link', { name: 'Create a new flow (opens the flows)' });
    expect(link.getAttribute('target')).toBe('_blank');
    expect(within(dialog).queryByRole('button', { name: 'Create a new flow' })).toBeNull();
  });
});
