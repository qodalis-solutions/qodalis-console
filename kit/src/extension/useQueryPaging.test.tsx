// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { fakeConsole, json, mountExtension } from '../testing';
import { defineExtension, useConsole } from './defineExtension';
import { useQueryPaging } from './useQueryPaging';

let unmount: (() => void) | undefined;
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
});

function Probe() {
  const paging = useQueryPaging();
  const rev = useQueryPaging({ prefix: 'rev' });
  const { path } = useConsole();
  return (
    <div>
      <output data-testid="state">{`${paging.page}/${paging.pageSize}`}</output>
      <output data-testid="rev">{`${rev.page}/${rev.pageSize}`}</output>
      <output data-testid="path">{path}</output>
      <button onClick={() => paging.setPage(2)}>page3</button>
      <button onClick={() => paging.setPage(0)}>first</button>
      <button onClick={() => paging.setPageSize(50)}>size50</button>
      <button onClick={() => paging.setPageSize(20)}>size20</button>
      <button onClick={() => paging.setPageSize(200)}>size200</button>
      <button onClick={() => rev.setPage(1)}>rev2</button>
    </div>
  );
}

async function open(path: string) {
  const fake = fakeConsole('x', { server: () => json({}), path });
  unmount = await mountExtension(defineExtension(Probe), fake.context);
}
const state = () => screen.getByTestId('state').textContent;
const path = () => screen.getByTestId('path').textContent;

describe('useQueryPaging', () => {
  it('reads a 1-based page and a size from the query, defaulting to the first page of 20', async () => {
    await open('/?page=3&size=50');
    expect(state()).toBe('2/50');
    unmount?.();
    cleanup();
    await open('/');
    expect(state()).toBe('0/20');
  });

  it('ignores invalid values and sizes the server would refuse (more than 100)', async () => {
    await open('/?page=0&size=200');
    expect(state()).toBe('0/20');
    unmount?.();
    cleanup();
    await open('/?page=abc&size=7');
    expect(state()).toBe('0/20');
  });

  it('writes the page and the size to the URL, leaves the defaults out and keeps other parameters', async () => {
    await open('/?status=draft');
    fireEvent.click(screen.getByText('page3'));
    expect(path()).toBe('/?status=draft&page=3');
    expect(state()).toBe('2/20');
    fireEvent.click(screen.getByText('first'));
    expect(path()).toBe('/?status=draft');
  });

  it('goes back to the first page when the size changes, and refuses sizes over 100', async () => {
    await open('/?page=4');
    fireEvent.click(screen.getByText('size50'));
    expect(path()).toBe('/?size=50');
    expect(state()).toBe('0/50');
    fireEvent.click(screen.getByText('size20'));
    expect(path()).toBe('/');
    fireEvent.click(screen.getByText('size200'));
    expect(path()).toBe('/');
  });

  it('keeps lists with a prefix apart', async () => {
    await open('/?page=2');
    fireEvent.click(screen.getByText('rev2'));
    expect(path()).toBe('/?page=2&revpage=2');
    expect(screen.getByTestId('rev').textContent).toBe('1/20');
    expect(state()).toBe('1/20');
  });
});

describe('useClampPage', () => {
  it('moves back to the last page when the total shrank under the page in the URL', async () => {
    const { useClampPage } = await import('./useQueryPaging');
    function Clamp({ total }: { total?: number }) {
      const paging = useQueryPaging();
      useClampPage(paging, total);
      const { path } = useConsole();
      return <output data-testid="path">{path}</output>;
    }
    const fake = fakeConsole('x', { server: () => json({}), path: '/?page=9' });
    unmount = await mountExtension(defineExtension(() => <Clamp total={45} />), fake.context);
    // 45 rows of 20 are 3 pages: page 9 becomes page 3
    expect(screen.getByTestId('path').textContent).toBe('/?page=3');
    unmount();
    cleanup();
    const loading = fakeConsole('x', { server: () => json({}), path: '/?page=9' });
    unmount = await mountExtension(defineExtension(() => <Clamp />), loading.context);
    expect(screen.getByTestId('path').textContent).toBe('/?page=9');
  });
});
