// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import type { DataExplorerSource } from './api';
import { SourceBadges } from './ui';
import { mountNode } from './results/testUtils';

const base: DataExplorerSource = { name: 's', description: '', language: 'sql', readOnly: true };
let unmount: (() => void) | undefined;
const show = async (source: DataExplorerSource) => { unmount = (await mountNode(<SourceBadges source={source} />)).unmount; };
afterEach(() => { act(() => unmount?.()); unmount = undefined; document.body.innerHTML = ''; });

describe('SourceBadges: masking', () => {
  it.each([
    ['strict', 'Masked: strict', /Queries the server cannot follow are refused, and masked columns come back hidden/],
    ['results', 'Masked: results only', /hidden by name only: an alias or an expression shows the real value/],
    ['off', 'Masking off', /masking rules are not applied/],
  ] as const)('%s: a badge next to Read-only with a tooltip in plain words', async (masking, label, tip) => {
    await show({ ...base, masking });
    expect(screen.getByText('Read-only')).toBeTruthy();
    const badge = screen.getByText(label);
    fireEvent.focus(badge.closest('[data-masking]')!);
    expect(await screen.findByText(tip)).toBeTruthy();
  });

  it('absent field: no masking badge', async () => {
    await show(base);
    expect(document.querySelector('[data-masking]')).toBeNull();
  });
});
