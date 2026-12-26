// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { createTranslations } from '@qodalis/console-kit';
import { chooseOption, fakeConsole, mountExtension } from '@qodalis/console-kit/testing';
import type { ConsoleExtension } from '@qodalis/console-kit';
import extension from '../index';
import { messages } from '../messages';
import { CATALOG } from '../test/catalog';
import { FLOWS, detailOf, flow, flowsServer, sampleDefinition } from '../test/fixtures';
import type { StepCatalogEntry } from '../types';
import type { CanvasProps } from './Canvas';
import { nodeSummary } from './definition';
import { localizeStep } from '../stepText';

vi.mock('./Canvas', () => ({
  default: (props: CanvasProps) => {
    (globalThis as { __canvas?: CanvasProps }).__canvas = props;
    return <div role="region" aria-label="Canvas stand-in"><ul>{props.definition.nodes.map(n => <li key={n.id}><button type="button" onClick={() => props.onSelect(n.id)}>{`select ${n.id}`}</button></li>)}</ul></div>;
  },
}));
const canvas = () => (globalThis as unknown as { __canvas: CanvasProps }).__canvas;

const module = extension as ConsoleExtension;
let unmount: (() => void) | undefined;
afterEach(() => { unmount?.(); unmount = undefined; cleanup(); vi.restoreAllMocks(); });

/** The `cache` setting and the `cache.invalidate` step exactly as the server's catalog describes them (flows plugin, steps/registry.ts). */
const CACHE_SCHEMA = {
  type: 'object', title: 'Cache the result', description: 'Keeps a successful result. HTTP: GET only',
  properties: { key: { type: 'string', title: 'Key', description: 'A template' }, ttlSeconds: { type: 'integer', title: 'Lifetime (seconds)', minimum: 1, maximum: 86400 } },
  required: ['key', 'ttlSeconds'],
};
const INVALIDATE: StepCatalogEntry = {
  type: 'cache.invalidate', title: 'Invalidate the cache', group: 'action', icon: '🧹', description: 'Deletes cache entries', ports: ['out'], requiredPermissions: ['flows:cache'], available: true, plugin: 'flows',
  configSchema: { type: 'object', required: ['namespace'], properties: { namespace: { type: 'string', title: 'Namespace' }, tags: { type: 'array', title: 'Tags', items: { type: 'string' } }, keys: { type: 'array', title: 'Keys', items: { type: 'string' } } } },
} as never;
const withCache = (e: StepCatalogEntry): StepCatalogEntry => (e.type === 'action.command' || e.type === 'action.http'
  ? { ...e, configSchema: { ...e.configSchema, properties: { ...(e.configSchema as { properties: object }).properties, cache: CACHE_SCHEMA } } as never }
  : e);
const CACHE_CATALOG = [...CATALOG.map(withCache), INVALIDATE];

const BIG = flow('big-orders', { title: 'Tell sales about big orders', hasDraftChanges: true });
async function open(definition = sampleDefinition()) {
  const server = flowsServer({ flows: [BIG, ...FLOWS.filter(f => f.name !== 'big-orders')], catalog: CACHE_CATALOG, details: { 'id-big-orders': detailOf(BIG, { definition }) } });
  const fake = fakeConsole('flows', { server: server.server, permissions: ['*'], path: '/id-big-orders/edit' });
  unmount = await mountExtension(module, fake.context);
  await screen.findByRole('region', { name: 'Canvas stand-in' });
}
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const nodeConfig = (id: string) => canvas().definition.nodes.find(n => n.id === id)!.config;

describe('the step cache in the builder', () => {
  it('the generated form shows "Cache the result" as a collapsed group with the two fields, written as one object', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'select tell' }));
    const panel = screen.getByRole('complementary', { name: /^Settings of/ });
    const summary = within(panel).getByText('Cache the result', { selector: 'summary' });
    expect((summary.closest('details') as HTMLDetailsElement).open).toBe(false);
    fireEvent.click(summary);
    type(within(panel).getByLabelText(/^Key/), 'rates-{{ trigger.input.code }}');
    type(within(panel).getByLabelText(/^Lifetime \(seconds\)/), '300');
    expect(nodeConfig('tell')).toEqual({ command: 'echo hi', cache: { key: 'rates-{{ trigger.input.code }}', ttlSeconds: 300 } });
    // The limits of the schema are checked on the field
    type(within(panel).getByLabelText(/^Lifetime \(seconds\)/), '90000');
    expect(within(panel).getAllByRole('alert').length).toBeGreaterThan(0);
  });

  it('says on the group that only GET requests can be cached when the written method is not GET', async () => {
    const def = sampleDefinition();
    def.nodes.push({ id: 'call', type: 'action.http', config: { method: 'POST', url: 'https://x.test', cache: { key: 'k', ttlSeconds: 60 } }, position: { x: 0, y: 528 } });
    def.edges.push({ id: 'e3', from: 'tell', to: 'call', port: 'out' });
    await open(def);
    fireEvent.click(screen.getByRole('button', { name: 'select call' }));
    const panel = screen.getByRole('complementary', { name: /^Settings of/ });
    expect(within(panel).getByText('Only GET requests can be cached: remove the cache setting or use GET.')).toBeTruthy();
    // GET, or no method at all, is fine
    await chooseOption('Method', 'GET');
    expect(within(panel).queryByText(/Only GET requests can be cached/)).toBeNull();
  });

  it('compares the method as the server does: exactly GET, so get is a problem too', async () => {
    const def = sampleDefinition();
    def.nodes.push({ id: 'call', type: 'action.http', config: { method: 'get', url: 'https://x.test', cache: { key: 'k', ttlSeconds: 60 } }, position: { x: 0, y: 528 } });
    def.edges.push({ id: 'e3', from: 'tell', to: 'call', port: 'out' });
    await open(def);
    fireEvent.click(screen.getByRole('button', { name: 'select call' }));
    const panel = screen.getByRole('complementary', { name: /^Settings of/ });
    expect(within(panel).getByText('Only GET requests can be cached: remove the cache setting or use GET.')).toBeTruthy();
  });

  it('offers the Invalidate the cache step among the actions, with its icon', async () => {
    await open();
    const actions = within(screen.getByRole('region', { name: 'Actions' }));
    fireEvent.click(actions.getByRole('button', { name: 'Add Invalidate the cache' }));
    expect(canvas().definition.nodes.some(n => n.type === 'cache.invalidate')).toBe(true);
    expect(actions.getByText('🧹')).toBeTruthy();
  });

  it('summarises the step on its node: namespace, tags and keys', () => {
    expect(nodeSummary({ id: 'x', type: 'cache.invalidate', config: { namespace: 'flows.steps', tags: ['flow:a'], keys: ['k1'] } } as never)).toBe('flows.steps #flow:a k1');
    expect(nodeSummary({ id: 'x', type: 'cache.invalidate', config: { namespace: 'flows.steps' } } as never)).toBe('flows.steps');
  });

  it('is translated: the step, its settings and the nested cache fields, in every language', () => {
    const t = (locale: string) => createTranslations(messages, locale).t as never;
    for (const locale of ['es', 'fr', 'de', 'pt', 'it', 'ja', 'ko', 'zh', 'ru', 'ro']) {
      const inv = localizeStep(INVALIDATE, t(locale));
      const en = localizeStep(INVALIDATE, t('en'));
      expect(inv.title, locale).not.toBe(en.title);
      expect(inv.description, locale).not.toBe(en.description);
      for (const type of ['action.http', 'action.command']) {
        const entry = CACHE_CATALOG.find(e => e.type === type)!;
        const props = (localizeStep(entry, t(locale)).configSchema as { properties: Record<string, { title: string; properties?: Record<string, { title: string }> }> }).properties;
        const enProps = (localizeStep(entry, t('en')).configSchema as { properties: Record<string, { title: string; properties?: Record<string, { title: string }> }> }).properties;
        expect(props.cache.title, `${locale} ${type}`).not.toBe(enProps.cache.title);
        expect(props.cache.properties!.key.title, `${locale} ${type}`).not.toBe(enProps.cache.properties!.key.title);
        expect(props.cache.properties!.ttlSeconds.title, `${locale} ${type}`).not.toBe(enProps.cache.properties!.ttlSeconds.title);
      }
    }
  });
});
