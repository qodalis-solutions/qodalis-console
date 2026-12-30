// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { defineExtension } from './defineExtension';
import { PluginRequired, type PluginRequiredProps } from './PluginRequired';
import { fakeConsole, json, mountExtension } from '../testing';

let unmount: (() => void) | undefined;
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
});

async function show(props: Partial<PluginRequiredProps>, permissions: string[]) {
  const Page = () => <PluginRequired plugin="flows" name="Flows" state="missing" title="Automate" text="Flows do things for you." starters={['Email me', 'Publish nightly']} {...props} />;
  const { context } = fakeConsole('site', { server: () => json({}), permissions });
  unmount = await mountExtension(defineExtension(Page), context);
}

describe('PluginRequired', () => {
  it('offers the install, a link into the plugin store searching the plugin, to who may install plugins', async () => {
    await show({}, ['console:install']);
    expect(screen.getByText('Automate')).toBeTruthy();
    expect(screen.getByText('Email me')).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Install Flows' });
    expect(link.getAttribute('href')).toBe('/plugins?tab=marketplace&kind=server&q=flows');
  });

  it('asks for an administrator without the permission to install plugins, and offers no link', async () => {
    await show({}, ['site:read']);
    expect(screen.getByText('Ask an administrator to install the Flows plugin.')).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('Flows do things for you.')).toBeTruthy();
  });

  it('says there is no access when the plugin is installed', async () => {
    await show({ state: 'noAccess' }, ['console:install']);
    expect(screen.getByText('You do not have access to Flows.')).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByText('Flows do things for you.')).toBeNull();
  });

  it('has a one-line form', async () => {
    await show({ compact: true }, ['console:install']);
    expect(screen.getByTestId('plugin-required').textContent).toContain('Flows do things for you.');
    expect(screen.queryByText('Automate')).toBeNull();
    expect(screen.getByRole('link', { name: 'Install Flows' })).toBeTruthy();
  });
});
