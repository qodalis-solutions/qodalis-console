// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { CATALOG } from '../test/catalog';
import type { FlowDefinition } from '../types';
import Canvas, { selfLoopPath, toNodes, type CanvasProps } from './Canvas';
import { issuesByNode } from './issues';

// jsdom has no layout: React Flow measures its container and its nodes
class FakeResizeObserver {
  constructor(private callback: ResizeObserverCallback) {}
  observe(target: Element) {
    this.callback([{ target, contentRect: { width: 800, height: 600, x: 0, y: 0, top: 0, left: 0, right: 800, bottom: 600 } as DOMRectReadOnly } as ResizeObserverEntry], this as unknown as ResizeObserver);
  }
  unobserve() {}
  disconnect() {}
}
const originals: Record<string, unknown> = {};
beforeAll(() => {
  originals.ResizeObserver = (globalThis as Record<string, unknown>).ResizeObserver;
  originals.DOMMatrixReadOnly = (globalThis as Record<string, unknown>).DOMMatrixReadOnly;
  (globalThis as Record<string, unknown>).ResizeObserver = FakeResizeObserver;
  (globalThis as Record<string, unknown>).DOMMatrixReadOnly = class { m22 = 1; constructor(public transform?: string) {} };
  (SVGElement.prototype as unknown as { getBBox: () => DOMRect }).getBBox = () => ({ x: 0, y: 0, width: 30, height: 12 }) as DOMRect;
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => 220 });
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 96 });
});
afterAll(() => {
  Object.assign(globalThis, originals);
});
afterEach(cleanup);

const definition: FlowDefinition = {
  schema: 1,
  nodes: [
    { id: 'trigger', type: 'trigger.manual', config: {}, position: { x: 0, y: 0 } },
    { id: 'check', type: 'control.if', name: 'Big order?', config: { condition: 'a > 1' }, position: { x: 0, y: 176 } },
    { id: 'tell', type: 'action.command', config: { command: 'echo hi' }, position: { x: 0, y: 352 } },
    { id: 'old', type: 'legacy.thing', config: {}, position: { x: 300, y: 352 } },
  ],
  edges: [
    { id: 'e1', from: 'trigger', to: 'check', port: 'out' },
    { id: 'e2', from: 'check', to: 'tell', port: 'true' },
    { id: 'e3', from: 'check', to: 'old', port: 'error' },
  ],
};

function props(extra: Partial<CanvasProps> = {}): CanvasProps {
  return {
    definition,
    catalog: CATALOG,
    selectedId: 'check',
    issues: issuesByNode([{ nodeId: 'tell', code: 'missing_field', field: 'command', message: 'command is required', severity: 'error' }]),
    readOnly: false,
    texts: { unavailable: 'Not available', issues: n => `${n} problems`, target: 'Input', label: 'Flow canvas' },
    onSelect: vi.fn(), onMove: vi.fn(), onConnect: vi.fn(), onDeleteNodes: vi.fn(), onDeleteEdges: vi.fn(),
    ...extra,
  };
}

describe('Canvas self loop', () => {
  it('draws an edge from a node back to itself round the card, with a path of real numbers', async () => {
    const loop: FlowDefinition = { schema: 1, nodes: [{ id: 'trigger', type: 'trigger.manual', config: {}, position: { x: 0, y: 0 } }, { id: 'tell', type: 'action.command', config: { command: 'x' }, position: { x: 0, y: 176 } }], edges: [{ id: 'e1', from: 'trigger', to: 'tell', port: 'out' }, { id: 'e2', from: 'tell', to: 'tell', port: 'out' }] };
    const { container } = render(<Canvas {...props({ definition: loop, selectedId: null })} />);
    await screen.findByTestId('node-tell');
    const path = container.querySelector('[data-id="e2"] .react-flow__edge-path')!.getAttribute('d')!;
    expect(path).toMatch(/^M /);
    expect(path).not.toMatch(/NaN|undefined/);
    expect(path).toContain('Q');
  });

  it('selfLoopPath goes out below, round the right and in from above', () => {
    expect(selfLoopPath(100, 200, 100, 100, 300)).toBe('M 100 200 V 216 Q 100 224 108 224 H 292 Q 300 224 300 216 V 84 Q 300 76 292 76 H 108 Q 100 76 100 84 V 100');
  });
});

describe('Canvas lanes', () => {
  it('draws a labelled band around the steps of a lane, and none without lanes', async () => {
    const lanes: FlowDefinition = { ...definition, nodes: definition.nodes.map(n => (n.id === 'check' || n.id === 'tell' ? { ...n, lane: 'Finance' } : n)) };
    const { rerender } = render(<Canvas {...props({ definition: lanes })} />);
    const band = await screen.findByTestId('lane-Finance');
    expect(within(band).getByText('Finance')).toBeTruthy();
    // it takes no clicks and is not a node that can be selected
    expect(band.className).toContain('pointer-events-none');
    rerender(<Canvas {...props()} />);
    expect(screen.queryByTestId('lane-Finance')).toBeNull();
  });
});

describe('Canvas (the real React Flow in jsdom)', () => {
  it('draws a card per node with its name, type, summary, issue mark and one handle per port', async () => {
    render(<Canvas {...props()} />);
    const check = await screen.findByTestId('node-check');
    expect(within(check).getByText('Big order?')).toBeTruthy();
    expect(within(check).getByText('If')).toBeTruthy();
    expect(within(check).getByText('a > 1')).toBeTruthy();
    // ports: true, false and error, each with its label and a source handle
    for (const port of ['true', 'false', 'error']) expect(within(check).getByText(port)).toBeTruthy();
    expect(check.querySelectorAll('.react-flow__handle.source')).toHaveLength(3);
    expect(check.querySelectorAll('.react-flow__handle.target')).toHaveLength(1);
    expect(check.querySelector('[data-handleid="error"]')).toBeTruthy();
    // the trigger has no input
    expect(screen.getByTestId('node-trigger').querySelectorAll('.react-flow__handle.target')).toHaveLength(0);
    // an issue is marked, with its text as the tooltip
    expect(within(screen.getByTestId('node-tell')).getByRole('img', { name: '1 problems' }).getAttribute('title')).toBe('command is required');
    // a type the server does not list is drawn as unavailable
    expect(within(screen.getByTestId('node-old')).getByText('Not available')).toBeTruthy();
  });

  it('labels the ports on the card (not the edges), and draws the error edge in the error colour', async () => {
    const { container } = render(<Canvas {...props()} />);
    await screen.findByTestId('node-check');
    const labels = [...container.querySelectorAll('.react-flow__edgelabel-renderer div')].map(n => n.textContent).filter(Boolean);
    expect(labels).toEqual([]);
    expect(within(screen.getByTestId('node-check')).getByText('true')).toBeTruthy();
    expect(within(screen.getByTestId('node-check')).getByText('error')).toBeTruthy();
    expect(container.querySelectorAll('.react-flow__edge')).toHaveLength(3);
    const error = container.querySelector('[data-id="e3"] .react-flow__edge-path') as SVGPathElement;
    expect(error.getAttribute('style')).toContain('var(--qcli-error)');
  });

  it('marks the selected node, and read-only turns off dragging and connecting', async () => {
    const { container, rerender } = render(<Canvas {...props()} />);
    const check = await screen.findByTestId('node-check');
    expect(check.closest('.react-flow__node')!.classList.contains('selected')).toBe(true);
    expect(container.querySelector('.react-flow__node.draggable')).toBeTruthy();
    rerender(<Canvas {...props({ readOnly: true })} />);
    expect(container.querySelector('.react-flow__node.draggable')).toBeNull();
    expect(container.querySelector('.react-flow__node.connectable')).toBeNull();
  });

  it('shows the controls and the minimap', async () => {
    const { container } = render(<Canvas {...props()} />);
    await screen.findByTestId('node-check');
    expect(container.querySelector('.react-flow__controls')).toBeTruthy();
    expect(container.querySelector('.react-flow__minimap')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Overview map' }));
    expect(container.querySelector('.react-flow__minimap')).toBeTruthy();
  });

  it('colours the nodes of a run by status, dims the ones that did not run, and marks the edges taken', async () => {
    const { container } = render(<Canvas {...props({ readOnly: true, nodeStatus: { check: 'completed', tell: 'failed' }, takenEdges: new Set(['e1', 'e2']), texts: { ...props().texts, status: s => `[${s}]` } })} />);
    await screen.findByTestId('node-check');
    expect(screen.getByTestId('node-check').getAttribute('data-status')).toBe('completed');
    expect(within(screen.getByTestId('node-check')).getByText('[completed]')).toBeTruthy();
    expect(screen.getByTestId('node-tell').getAttribute('data-status')).toBe('failed');
    expect(screen.getByTestId('node-tell').className).toContain('border-error');
    // 'old' has no row: dimmed; the trigger has none either but always ran
    expect(screen.getByTestId('node-old').className).toContain('opacity-40');
    expect(screen.getByTestId('node-trigger').className).not.toContain('opacity-40');
    const style = (id: string) => (container.querySelector(`[data-id="${id}"] .react-flow__edge-path`) as SVGPathElement).getAttribute('style') ?? '';
    expect(style('e1')).toContain('var(--qcli-primary)');
    expect(container.querySelector('[data-id="e1"]')!.classList.contains('taken')).toBe(true);
    expect(style('e3')).toContain('opacity: 0.35');
    expect(container.querySelector('[data-id="e3"]')!.classList.contains('taken')).toBe(false);
  });

  it('reports a click on a node', async () => {
    const onNodeClick = vi.fn();
    const onSelect = vi.fn();
    render(<Canvas {...props({ readOnly: true, onNodeClick, onSelect })} />);
    fireEvent.click(await screen.findByTestId('node-tell'));
    expect(onNodeClick).toHaveBeenCalledWith('tell');
    expect(onSelect).toHaveBeenCalledWith('tell');
  });

  it('draws nothing of a run without statuses', async () => {
    render(<Canvas {...props()} />);
    await screen.findByTestId('node-check');
    expect(screen.getByTestId('node-tell').getAttribute('data-status')).toBeNull();
    expect(screen.getByTestId('node-old').className).not.toContain('opacity-40');
  });
});

describe('Canvas debugging', () => {
  const debug = (breakpoints: string[], pausedAt?: string, toggle = vi.fn()) => ({ breakpoints: new Set(breakpoints), pausedAt, toggle, label: (id: string, set: boolean) => `${set ? 'Remove' : 'Set'} breakpoint ${id}` });

  it('a step’s marker toggles its breakpoint, and the step the run stands before is marked', async () => {
    const toggle = vi.fn();
    render(<Canvas {...props({ readOnly: true, debug: debug(['tell'], 'check', toggle) })} />);
    await screen.findByTestId('node-check');
    expect(screen.getByTestId('node-check').getAttribute('data-paused')).toBe('true');
    expect(screen.getByRole('button', { name: 'Remove breakpoint tell' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Set breakpoint check' }));
    expect(toggle).toHaveBeenCalledWith('check');
    // no marker on the trigger, and none outside debugging
    expect(screen.queryByRole('button', { name: /breakpoint trigger/ })).toBeNull();
  });

  it('a run event changing one step’s status hands back the same node objects for every other step', () => {
    const toggle = vi.fn();
    const base = props({ nodeStatus: { check: 'completed' }, debug: debug([], undefined, toggle) });
    const first = toNodes(base);
    const next = toNodes({ ...base, nodeStatus: { check: 'completed', tell: 'running' }, debug: debug([], undefined, toggle) }, new Map(first.map(n => [n.id, n])));
    const changed = next.filter(n => !first.includes(n)).map(n => n.id);
    expect(changed).toEqual(['tell']);
  });
});
