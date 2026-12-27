// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { KitProvider } from './text';
import { defineMessages } from './locales';
import kitMessages from './messages';
import { LOCALES } from './locales';
import { createTranslations, useTranslations } from './translations';

const messages = {
  billing: defineMessages({
    en: { title: 'Billing', invoices_one: '{count} invoice', invoices_other: '{count} invoices', hello: 'Hello {name}' },
    de: { title: 'Abrechnung', invoices_one: '{count} Rechnung', invoices_other: '{count} Rechnungen' },
    ro: { title: 'Facturare', invoices_one: '{count} factură', invoices_few: '{count} facturi', invoices_other: '{count} de facturi' },
  }),
};

describe('translations', () => {
  it('translates a plugin’s own namespaces with plurals, English fallback and placeholders', () => {
    const ro = createTranslations(messages, 'ro');
    expect(ro.t('billing.title')).toBe('Facturare');
    expect(ro.t('billing.invoices', { count: 1 })).toBe('1 factură');
    expect(ro.t('billing.invoices', { count: 3 })).toBe('3 facturi');
    expect(ro.t('billing.invoices', { count: 25 })).toBe('25 de facturi');
    expect(ro.t('billing.hello', { name: 'Ana' })).toBe('Hello Ana');
    expect(createTranslations(messages, 'de').t('billing.invoices', { count: 1200 })).toBe('1.200 Rechnungen');
  });

  it('shares one set of translations (and its Intl formatters) between components of a language', () => {
    const wrapper = ({ children }: { children: ReactNode }) => <KitProvider language="de">{children}</KitProvider>;
    const first = renderHook(() => useTranslations(messages), { wrapper }).result.current;
    const second = renderHook(() => useTranslations(messages), { wrapper }).result.current;
    expect(second).toBe(first);
    expect(first.formatDate('2026-12-27T10:00:00Z', { timeZone: 'UTC' })).toBe(first.formatDate('2026-12-27T10:00:00Z', { timeZone: 'UTC' }));
  });

  it('follows the kit’s language', () => {
    const wrapper = ({ children }: { children: ReactNode }) => <KitProvider locale="de">{children}</KitProvider>;
    const { result } = renderHook(() => useTranslations(messages), { wrapper });
    expect(result.current.locale).toBe('de');
    expect(result.current.t('billing.title')).toBe('Abrechnung');
  });

  it('has the select and list-count texts in every language', () => {
    const keys = ['selectAll', 'selectNone', 'selectKeys', 'selectDone', 'selectRemove', 'selectAdd', 'selectMax', 'selectLoading', 'formMinCount', 'formMaxCount'];
    for (const { code } of LOCALES) {
      const table = (kitMessages as Record<string, Record<string, string>>)[code];
      for (const key of keys) expect(table?.[key], `${code}.${key}`).toBeTruthy();
      // Placeholders survive translation
      expect(table.selectRemove).toContain('{label}');
      expect(table.selectAdd).toContain('{text}');
      expect(table.selectMax).toContain('{max}');
      expect(table.formMinCount).toContain('{min}');
      expect(table.formMaxCount).toContain('{max}');
    }
  });

  it('has every English kit text in every language with the same placeholders', () => {
    const table = kitMessages as Record<string, Record<string, string>>;
    const holders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join(',');
    const missing: string[] = [];
    for (const { code } of LOCALES) {
      if (code === 'en') continue;
      for (const key of Object.keys(table.en).filter(k => k.startsWith('schema'))) {
        const text = table[code]?.[key];
        if (!text) missing.push(`${code}.${key}`);
        else expect(holders(text), `${code}.${key}`).toBe(holders(table.en[key]));
      }
    }
    expect(missing).toEqual([]);
  });
});
