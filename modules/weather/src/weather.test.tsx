// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { LOCALES, type ConsoleExtension } from '@qodalis/console-kit';
import { fakeConsole, json, mountExtension, type FakeServer } from '@qodalis/console-kit/testing';
import extension from './index';
import { messages } from './messages';
import { MAX_RECENT, RECENT_KEY, readRecentPlaces, withRecentPlace, writeRecentPlaces } from './recentPlaces';
import { configHref, conditionIcon, localDate } from './conditions';

const module = extension as ConsoleExtension;

const current = (query: string, location: string, extra: Record<string, unknown> = {}) => ({
  query, location, condition: 'Partly cloudy', temperatureC: 12, feelsLikeC: 10, humidity: 71, windKmh: 14,
  windDirection: 'WSW', visibilityKm: 10, pressureHpa: 1016, observedAt: new Date(Date.now() - 5 * 60_000).toISOString(), ...extra,
});
const forecast = (query: string, location: string) => ({
  query, location,
  days: [
    { date: '2026-12-03', condition: 'Light rain', minC: 6, maxC: 11, rain: 80 },
    { date: '2026-12-04', condition: 'Sunny', minC: 4, maxC: 9, rain: 0 },
    { date: '2026-12-05', condition: 'Heavy snow', minC: -2, maxC: 1, rain: null },
  ],
});

const PLACES: Record<string, string> = { '': 'London, United Kingdom', paris: 'Paris, France', oslo: 'Oslo, Norway' };

/** The weather plugin's API: `?location=` picks the place (none: London), `fail` answers 502 for every place. */
function weatherServer(options: { fail?: string } = {}): FakeServer {
  return path => {
    const url = new URL(path, 'http://server');
    if (options.fail) return json({ error: options.fail }, 502);
    const query = (url.searchParams.get('location') ?? '').toLowerCase();
    const location = PLACES[query] ?? `${query}, Somewhere`;
    if (url.pathname === '/api/v1/qcli/weather/current') return json(current(query || 'london', location));
    if (url.pathname === '/api/v1/qcli/weather/forecast') return json(forecast(query || 'london', location));
    return json({ error: 'not found' }, 404);
  };
}

let unmount: (() => void) | undefined;
let console_: ReturnType<typeof fakeConsole>;

async function renderPage(server: FakeServer, options: { path?: string; permissions?: string[]; language?: string } = {}) {
  console_ = fakeConsole('weather', { server, ...options });
  unmount = await mountExtension(module, console_.context);
}

const weatherRequests = () => console_.state.requests.map(r => r.path).filter(p => p.startsWith('/api/v1/qcli/weather/'));

beforeEach(() => localStorage.clear());
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
  vi.restoreAllMocks();
});

describe('WeatherPage', () => {
  it('shows the default location’s current conditions and 3-day forecast', async () => {
    await renderPage(weatherServer());

    const now = await screen.findByRole('region', { name: 'Now: London, United Kingdom' });
    expect(within(now).getByText('12°C')).toBeTruthy();
    expect(within(now).getByText('Partly cloudy')).toBeTruthy();
    expect(within(now).getByText('Feels like 10°C')).toBeTruthy();
    expect(within(now).getByText('71%')).toBeTruthy();
    expect(within(now).getByText('14 km/h WSW')).toBeTruthy();
    expect(within(now).getByText('10 km')).toBeTruthy();
    expect(within(now).getByText('1,016 hPa')).toBeTruthy();
    expect(within(now).getByText(/^Updated 5 minutes ago$/)).toBeTruthy();

    const days = within(screen.getByRole('region', { name: 'Forecast' })).getAllByRole('listitem');
    expect(days).toHaveLength(3);
    expect(within(days[0]).getByText('Light rain')).toBeTruthy();
    expect(within(days[0]).getByText('11°C')).toBeTruthy();
    expect(within(days[0]).getByText('80%')).toBeTruthy();
    expect(within(days[0]).getByText(/Thursday, Dec 3|Thursday 3 Dec/)).toBeTruthy();
    expect(within(days[2]).getByText('—')).toBeTruthy();

    // The default location: asked for without ?location=
    expect(weatherRequests().sort()).toEqual(['/api/v1/qcli/weather/current', '/api/v1/qcli/weather/forecast']);
    // Nothing typed: nothing remembered
    expect(screen.queryByText('Recent places')).toBeNull();
  });

  it('shows the server’s message when wttr.in fails (502), with Retry', async () => {
    await renderPage(weatherServer({ fail: 'failed to fetch weather data: connect ETIMEDOUT' }));

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Could not load the weather')).toBeTruthy();
    expect(within(alert).getByText(/failed to fetch weather data: connect ETIMEDOUT/)).toBeTruthy();
    const before = weatherRequests().length;
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(weatherRequests().length).toBe(before + 2));
  });

  it('fetches the place typed, keeps it in the URL and remembers it', async () => {
    await renderPage(weatherServer());
    await screen.findByRole('region', { name: 'Now: London, United Kingdom' });

    fireEvent.change(screen.getByLabelText('Place'), { target: { value: '  Paris ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));

    expect(await screen.findByRole('region', { name: 'Now: Paris, France' })).toBeTruthy();
    expect(console_.state.path).toBe('/?place=Paris');
    expect(weatherRequests()).toContain('/api/v1/qcli/weather/current?location=Paris');
    expect(weatherRequests()).toContain('/api/v1/qcli/weather/forecast?location=Paris');
    expect(JSON.parse(localStorage.getItem(RECENT_KEY)!)).toEqual(['Paris']);
    expect(screen.getByRole('button', { name: 'Show the weather in Paris' }).getAttribute('aria-current')).toBe('true');
  });

  it('keeps Show disabled while the field is empty and no place is set, and enables it when typing', async () => {
    await renderPage(weatherServer());
    await screen.findByRole('region', { name: 'Now: London, United Kingdom' });
    const show = screen.getByRole('button', { name: 'Show' }) as HTMLButtonElement;
    expect(show.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Place'), { target: { value: 'Oslo' } });
    expect(show.disabled).toBe(false);
    fireEvent.change(screen.getByLabelText('Place'), { target: { value: '  ' } });
    expect(show.disabled).toBe(true);
  });

  it('opens a recent place from its chip; an emptied field shows the default location again', async () => {
    writeRecentPlaces(['Oslo', 'Paris']);
    await renderPage(weatherServer(), { path: '/?place=Paris' });
    expect(await screen.findByRole('region', { name: 'Now: Paris, France' })).toBeTruthy();
    expect((screen.getByLabelText('Place') as HTMLInputElement).value).toBe('Paris');

    fireEvent.click(screen.getByRole('button', { name: 'Show the weather in Oslo' }));
    expect(await screen.findByRole('region', { name: 'Now: Oslo, Norway' })).toBeTruthy();
    expect((screen.getByLabelText('Place') as HTMLInputElement).value).toBe('Oslo');
    expect(JSON.parse(localStorage.getItem(RECENT_KEY)!)).toEqual(['Oslo', 'Paris']);

    fireEvent.change(screen.getByLabelText('Place'), { target: { value: '' } });
    fireEvent.submit(screen.getByRole('search'));
    expect(await screen.findByRole('region', { name: 'Now: London, United Kingdom' })).toBeTruthy();
    expect(console_.state.path).toBe('/');
  });

  it('Refresh asks the server again for the same place', async () => {
    await renderPage(weatherServer(), { path: '/?place=oslo' });
    await screen.findByRole('region', { name: 'Now: Oslo, Norway' });
    const before = weatherRequests().length;
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Refresh' })));
    await waitFor(() => expect(weatherRequests().length).toBe(before + 2));
    expect(weatherRequests().slice(-2).every(p => p.endsWith('?location=oslo'))).toBe(true);
  });

  it('links the default location to the Config page only for users who may read it', async () => {
    await renderPage(weatherServer(), { permissions: ['config:read'] });
    const link = await screen.findByRole('link', { name: /Default location/ });
    expect(link.getAttribute('href')).toBe('/system/config?provider=weather');
    unmount?.();
    cleanup();

    await renderPage(weatherServer(), { permissions: ['admin:access'] });
    await screen.findByRole('region', { name: 'Now: London, United Kingdom' });
    expect(screen.queryByRole('link', { name: /Default location/ })).toBeNull();
  });

  it('speaks the reader’s language', async () => {
    await renderPage(weatherServer(), { language: 'ro' });
    expect(await screen.findByRole('region', { name: 'Acum: London, United Kingdom' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Vremea' })).toBeTruthy();
    expect(screen.getByText('Prognoză')).toBeTruthy();
  });
});

describe('overview card', () => {
  it('is a stat card', () => {
    expect(module.overview?.cards?.map(c => [c.id, c.size])).toEqual([['current-weather', 'stat']]);
  });

  async function mountCard(server: FakeServer) {
    console_ = fakeConsole('weather', { server });
    const card = module.overview!.cards![0];
    const host = document.createElement('div');
    document.body.appendChild(host);
    let off: void | (() => void);
    await act(async () => {
      off = await card.mount(host, console_.context);
    });
    unmount = () => {
      act(() => {
        if (typeof off === 'function') off();
      });
      host.remove();
    };
    return host;
  }

  it('shows the default location’s condition and temperature and opens the page', async () => {
    const host = await mountCard(weatherServer());
    expect(await within(host).findByText('12°C')).toBeTruthy();
    expect(within(host).getByText('Partly cloudy')).toBeTruthy();
    expect(within(host).getByText(/London, United Kingdom/)).toBeTruthy();
    expect(weatherRequests()).toEqual(['/api/v1/qcli/weather/current']);

    console_.context.navigate('/elsewhere');
    fireEvent.click(within(host).getByRole('button', { name: /^Open the weather page/ }));
    expect(console_.state.path).toBe('/');
  });

  it('says the weather could not be loaded', async () => {
    const host = await mountCard(weatherServer({ fail: 'failed to fetch weather data: 503' }));
    expect(await within(host).findByText('Could not load the weather')).toBeTruthy();
  });
});

describe('recent places', () => {
  it('puts the latest first, once (any case), at most 5', () => {
    let places: string[] = [];
    for (const p of ['a', 'b', 'c', 'd', 'e', 'f']) places = withRecentPlace(places, p);
    expect(places).toEqual(['f', 'e', 'd', 'c', 'b']);
    expect(places).toHaveLength(MAX_RECENT);
    expect(withRecentPlace(['Paris', 'Oslo'], ' oslo ')).toEqual(['oslo', 'Paris']);
    expect(withRecentPlace(['Paris'], '  ')).toEqual(['Paris']);
  });

  it('ignores what storage holds when it is not a list of places', () => {
    localStorage.setItem(RECENT_KEY, '{nope');
    expect(readRecentPlaces()).toEqual([]);
    localStorage.setItem(RECENT_KEY, JSON.stringify(['Oslo', 3, '', 'Rome', 'a', 'b', 'c', 'd']));
    expect(readRecentPlaces()).toEqual(['Oslo', 'Rome', 'a', 'b', 'c']);
  });

  it('works without storage (private mode, blocked)', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied'); });
    expect(readRecentPlaces()).toEqual([]);
    expect(() => writeRecentPlaces(['Oslo'])).not.toThrow();

    await renderPage(weatherServer(), { path: '/?place=oslo' });
    expect(await screen.findByRole('region', { name: 'Now: Oslo, Norway' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Show the weather in oslo' })).toBeTruthy();
  });
});

describe('helpers', () => {
  it('picks a symbol for the condition', () => {
    expect(conditionIcon('Patchy light rain with thunder')).toBe('⛈️');
    expect(conditionIcon('Light snow')).toBe('❄️');
    expect(conditionIcon('Moderate rain')).toBe('🌧️');
    expect(conditionIcon('Partly cloudy')).toBe('⛅');
    expect(conditionIcon('Overcast')).toBe('☁️');
    expect(conditionIcon('Sunny')).toBe('☀️');
    expect(conditionIcon(null)).toBe('🌡️');
  });

  it('gives every WMO condition text of the server a fitting icon', () => {
    const icons: Record<string, string> = {
      'Clear': '☀️', 'Mainly clear': '🌤️', 'Partly cloudy': '⛅', 'Overcast': '☁️',
      'Fog': '🌫️', 'Freezing fog': '🌫️',
      'Light drizzle': '🌧️', 'Drizzle': '🌧️', 'Heavy drizzle': '🌧️', 'Light freezing drizzle': '🌧️', 'Freezing drizzle': '🌧️',
      'Light rain': '🌧️', 'Rain': '🌧️', 'Heavy rain': '🌧️', 'Light freezing rain': '🌧️', 'Freezing rain': '🌧️',
      'Light snow': '❄️', 'Snow': '❄️', 'Heavy snow': '❄️', 'Snow grains': '❄️',
      'Light rain shower': '🌧️', 'Rain shower': '🌧️', 'Heavy rain shower': '🌧️',
      'Light snow shower': '❄️', 'Heavy snow shower': '❄️',
      'Thunderstorm': '⛈️', 'Thunderstorm with light hail': '⛈️', 'Thunderstorm with heavy hail': '⛈️',
    };
    expect(Object.keys(icons)).toHaveLength(28);
    for (const [text, icon] of Object.entries(icons)) expect(conditionIcon(text), text).toBe(icon);
    // The text is matched whatever its case
    expect(conditionIcon('LIGHT RAIN')).toBe('🌧️');
  });

  it('reads a forecast date as a local date', () => {
    const date = localDate('2026-12-03')!;
    expect([date.getFullYear(), date.getMonth(), date.getDate()]).toEqual([2026, 11, 3]);
    expect(localDate('tomorrow')).toBeNull();
  });

  it('links to the Console’s Config page from the module’s page', () => {
    expect(configHref('/qcli/admin/x/weather')).toBe('/qcli/admin/system/config?provider=weather');
  });
});

describe('weather messages', () => {
  it('translate every English text in the 10 other languages', () => {
    const base = (key: string) => key.replace(/_(zero|one|two|few|many|other)$/, '');
    for (const [ns, all] of Object.entries(messages)) {
      const en = Object.keys(all.en);
      for (const { code } of LOCALES.filter(l => l.code !== 'en')) {
        const own = (all as Record<string, Record<string, string> | undefined>)[code] ?? {};
        const missing = en.filter(key => !(key in own) && !(base(key) !== key && `${base(key)}_other` in own));
        expect({ ns, code, missing }).toEqual({ ns, code, missing: [] });
      }
    }
  });
});
