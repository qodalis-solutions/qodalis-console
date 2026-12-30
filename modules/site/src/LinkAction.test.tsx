// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { defineExtension, type ConsoleExtension } from '@qodalis/console-kit';
import { fakeConsole, mountExtension } from '@qodalis/console-kit/testing';
import type { LinkValue } from '@qodalis/site-engine';
import LinkPicker from './pickers/LinkPicker';
import { linkProblem } from './menusView';

let unmount: (() => void) | undefined;
afterEach(() => {
  unmount?.();
  cleanup();
});

describe('a link that is an action (a button that starts a flow)', () => {
  it('is no problem for a menu, which leaves it as it is', () => {
    expect(linkProblem({ type: 'action', actionId: 'a1' })).toBeNull();
    expect(linkProblem({ type: 'action', placeholder: 'order' })).toBeNull();
  });

  it('is shown read-only as "Action: <id>" by the link picker and not changed', async () => {
    const changes: Array<LinkValue | null> = [];
    const value: LinkValue = { type: 'action', actionId: 'send-order' };
    const fake = fakeConsole('site', { server: () => new Response('{"items":[],"total":0}', { headers: { 'Content-Type': 'application/json' } }), permissions: ['*'] });
    unmount = await mountExtension(defineExtension(() => <LinkPicker siteId="s1" label="Link" value={value} onChange={v => changes.push(v)} />) as ConsoleExtension, fake.context);
    expect((await screen.findByTestId('link-action')).textContent).toBe('Action: send-order');
    expect(changes).toEqual([]);
  });
});
