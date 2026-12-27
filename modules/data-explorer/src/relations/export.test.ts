// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { fileStem, readPalette, splitColor } from './exportDiagram';
import { fit } from './model';
import { pathOf, routeBetween } from './route';

describe('colours of an exported diagram', () => {
  it('splits translucent colours into a hex colour and an opacity', () => {
    expect(splitColor('rgba(255, 255, 255, 0.05)')).toEqual({ color: '#ffffff', opacity: 0.05 });
    expect(splitColor('rgb(15 23 42 / 50%)')).toEqual({ color: '#0f172a', opacity: 0.5 });
    expect(splitColor('#abc')).toEqual({ color: '#aabbcc', opacity: 1 });
    expect(splitColor('#8a95f8')).toEqual({ color: '#8a95f8', opacity: 1 });
    expect(splitColor('hotpink')).toEqual({ color: 'hotpink', opacity: 1 });
  });
  it('reads the theme custom properties of an element, with a fallback for the ones it lacks', () => {
    const el = document.createElement('div');
    el.style.setProperty('--qcli-popover', '#123456');
    document.body.appendChild(el);
    const palette = readPalette(el);
    el.remove();
    expect(palette.popover).toBe('#123456');
    expect(palette.border).toMatch(/^#|rgb/);
  });
  it('names the files after the source, safely', () => {
    expect(fileStem('demo postgres/1')).toBe('demo-postgres-1');
    expect(fileStem('///')).toBe('source');
  });
});

describe('cutting a name to a width', () => {
  it('never leaves half of an emoji (encoding the text would throw)', () => {
    for (const max of [20, 33, 47, 61, 90]) {
      const cut = fit('😀'.repeat(60), max);
      expect(cut.endsWith('…')).toBe(true);
      expect(() => encodeURIComponent(cut)).not.toThrow();
    }
  });
});

describe('routes', () => {
  const rect = (x: number, y: number, width = 100, height = 60) => ({ x, y, width, height });
  it('joins two boxes side by side with a vertical run between them', () => {
    const route = routeBetween('e', rect(300, 100), rect(0, 0), 30, 30, []);
    expect([route.fromSide, route.toSide]).toEqual(['left', 'right']);
    expect(route.points[0]).toEqual({ x: 300, y: 130 });
    expect(route.points[route.points.length - 1]).toEqual({ x: 100, y: 30 });
  });
  it('moves the vertical run out of the way of a box in the middle', () => {
    const blocker = rect(190, 60, 20, 30);
    const route = routeBetween('e', rect(300, 100), rect(0, 0), 30, 30, [blocker]);
    const run = route.points.find((p, i) => route.points[i + 1] && p.x === route.points[i + 1].x && p.y !== route.points[i + 1].y)!;
    expect(run.x < 184 || run.x > 216).toBe(true);
  });
  it('goes round by the right when the boxes are one above the other', () => {
    const route = routeBetween('e', rect(0, 200), rect(0, 0), 30, 30, []);
    expect([route.fromSide, route.toSide]).toEqual(['right', 'right']);
    expect(Math.max(...route.points.map(p => p.x))).toBeGreaterThan(100);
  });
  it('writes a path with rounded corners', () => {
    expect(pathOf([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 50 }])).toBe('M0 0L41 0Q50 0 50 9L50 50');
  });
});
