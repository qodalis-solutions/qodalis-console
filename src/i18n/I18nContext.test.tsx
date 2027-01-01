// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider, useI18n, type Locale } from '.';
import { createLanguages } from './languages';
import { LOCALE_STORAGE_KEY } from './currentLocale';

// The test catalogs hold every language (as dev does); the fake loaders decide which count as loaded
function deferred() {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function Probe() {
  const { t, locale, setLocale } = useI18n();
  return (
    <div>
      <span data-testid="locale">{locale}</span>
      <span data-testid="text">{t('common.refresh')}</span>
      <button onClick={() => setLocale('es')}>es</button>
      <button onClick={() => setLocale('fr')}>fr</button>
      <button onClick={() => setLocale('en')}>en</button>
    </div>
  );
}

const text = () => screen.getByTestId('text').textContent;
const shown = () => screen.getByTestId('locale').textContent;

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('I18nProvider with languages that load on demand', () => {
  it('starts in English when the saved language is not loaded, and keeps it saved', () => {
    localStorage.setItem(LOCALE_STORAGE_KEY, 'es');
    render(<I18nProvider languages={createLanguages({ es: () => new Promise(() => {}) })}><Probe /></I18nProvider>);
    expect(shown()).toBe('en');
    expect(text()).toBe('Refresh');
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('es');
  });

  it('starts in the saved language when it is loaded', async () => {
    localStorage.setItem(LOCALE_STORAGE_KEY, 'es');
    const languages = createLanguages({ es: () => Promise.resolve() });
    await languages.load('es');
    render(<I18nProvider languages={languages}><Probe /></I18nProvider>);
    expect(shown()).toBe('es');
    expect(text()).toBe('Actualizar');
  });

  it('loads the language first and switches after, with no English flash', async () => {
    const chunk = deferred();
    render(<I18nProvider languages={createLanguages({ es: () => chunk.promise })}><Probe /></I18nProvider>);
    fireEvent.click(screen.getByText('es'));
    expect(shown()).toBe('en');
    expect(text()).toBe('Refresh');
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBeNull();
    await act(async () => chunk.resolve());
    expect(shown()).toBe('es');
    expect(text()).toBe('Actualizar');
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('es');
    expect(document.documentElement.lang).toBe('es');
  });

  it('switches at once to a language that is already loaded, and to English', async () => {
    const languages = createLanguages({ es: () => Promise.resolve() });
    render(<I18nProvider languages={languages}><Probe /></I18nProvider>);
    fireEvent.click(screen.getByText('es'));
    await act(async () => {});
    fireEvent.click(screen.getByText('en'));
    expect(shown()).toBe('en');
    fireEvent.click(screen.getByText('es'));
    expect(shown()).toBe('es');
  });

  it('stays on the current language and says so when the language cannot be loaded, then tries again', async () => {
    const first = deferred();
    let attempt = 0;
    const loaders = { es: () => (attempt++ === 0 ? first.promise : Promise.resolve()) };
    render(<I18nProvider languages={createLanguages(loaders)}><Probe /></I18nProvider>);
    fireEvent.click(screen.getByText('es'));
    await act(async () => first.reject(new Error('chunk failed')));
    expect(shown()).toBe('en');
    expect(text()).toBe('Refresh');
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBeNull();
    expect((await screen.findByRole('alert')).textContent).toContain('Español');
    fireEvent.click(screen.getByText('es'));
    await act(async () => {});
    expect(shown()).toBe('es');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('applies only the last language asked for when two loads are in flight', async () => {
    const es = deferred();
    const fr = deferred();
    render(<I18nProvider languages={createLanguages({ es: () => es.promise, fr: () => fr.promise })}><Probe /></I18nProvider>);
    fireEvent.click(screen.getByText('es'));
    fireEvent.click(screen.getByText('fr'));
    await act(async () => fr.resolve());
    expect(shown()).toBe('fr');
    await act(async () => es.resolve());
    expect(shown()).toBe('fr');
  });

  it('says nothing when an older request fails after a newer one won', async () => {
    const es = deferred();
    render(<I18nProvider languages={createLanguages({ es: () => es.promise, fr: () => Promise.resolve() })}><Probe /></I18nProvider>);
    fireEvent.click(screen.getByText('es'));
    fireEvent.click(screen.getByText('fr'));
    await act(async () => {});
    await act(async () => es.reject(new Error('late')));
    expect(shown()).toBe('fr');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('I18nProvider with the eager catalogs', () => {
  it('switches synchronously (no chunks)', () => {
    render(<I18nProvider><Probe /></I18nProvider>);
    fireEvent.click(screen.getByText('es'));
    expect(shown() as Locale).toBe('es');
  });
});
