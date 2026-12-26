// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import Panel from './Panel';
import Tile, { type TileLinkProps } from './Tile';

afterEach(cleanup);

describe('Tile', () => {
  it('shows the label, the value and the hint, and is not a link without `to`', () => {
    render(<Tile testId="t" label="Enabled flows" value="9" hint="of 12" tone="error" />);
    const tile = screen.getByTestId('t');
    expect(tile.tagName).toBe('DIV');
    expect(tile.textContent).toContain('Enabled flows');
    expect(tile.textContent).toContain('of 12');
    expect(within(tile).getByTestId('tile-value').textContent).toBe('9');
    expect(within(tile).getByTestId('tile-value').className).toContain('text-error');
  });

  it('is a link with `to`, drawn by the link component it is given (a plain anchor by default)', () => {
    render(<Tile testId="plain" label="a" value="1" to="/x" />);
    expect(screen.getByTestId('plain').getAttribute('href')).toBe('/x');
    const Custom = ({ to, ...props }: TileLinkProps) => <a data-custom href={`/base${to}`} {...props} />;
    render(<Tile testId="custom" label="b" value="2" to="/y" link={Custom} />);
    expect(screen.getByTestId('custom').getAttribute('href')).toBe('/base/y');
  });
});

describe('Panel', () => {
  it('is a region named by its title, with the actions beside it', () => {
    render(<Panel title="Most active" actions={<button type="button">Go</button>}><p>content</p></Panel>);
    const region = screen.getByRole('region', { name: 'Most active' });
    expect(within(region).getByRole('heading', { name: 'Most active' })).toBeTruthy();
    expect(within(region).getByRole('button', { name: 'Go' })).toBeTruthy();
    expect(region.textContent).toContain('content');
  });
});
