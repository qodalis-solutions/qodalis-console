// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { chooseOption, json } from '@qodalis/console-kit/testing';
import { contrastRatio, defaultTheme } from '@qodalis/site-engine';
import { formatRatio } from './themeView';
import { renderSite, unmountSite } from './test/mount';

afterEach(unmountSite);

const input = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
const frame = () => screen.getByTestId('preview-frame') as HTMLIFrameElement;
const type = (name: string, value: string) => fireEvent.change(input(name), { target: { value } });
const puts = (site: Awaited<ReturnType<typeof renderSite>>['site']) => site.calls.filter(c => c.method === 'PUT' && c.path.endsWith('/sites/s1'));
const save = () => screen.getByRole('button', { name: 'Save theme' }) as HTMLButtonElement;

async function open(permissions?: string[], options = {}) {
  const ctx = await renderSite('/s1?tab=theme', options, permissions);
  await screen.findByLabelText('Primary');
  return ctx;
}

describe('Theme tab', () => {
  it('shows the tokens of the site, a hex input with a color picker in sync, and the home page preview', async () => {
    await open();
    expect(input('Primary').value).toBe('#2f5bea');
    expect((screen.getByLabelText('Primary (color picker)') as HTMLInputElement).value).toBe('#2f5bea');
    type('Primary', '#abc');
    expect((screen.getByLabelText('Primary (color picker)') as HTMLInputElement).value).toBe('#aabbcc');
    fireEvent.change(screen.getByLabelText('Primary (color picker)'), { target: { value: '#112233' } });
    expect(input('Primary').value).toBe('#112233');
    await waitFor(() => expect(frame().getAttribute('srcdoc')).toContain('A headline in the heading font'));
    expect(frame().getAttribute('sandbox')).toBe('allow-same-origin');
    expect(input('Corner radius').value).toBe('10');
    expect(input('Content width').value).toBe('1120');
  });

  it('keeps the slider and the number of the radius together', async () => {
    await open();
    fireEvent.change(screen.getByLabelText('Corner radius (slider)'), { target: { value: '16' } });
    expect(input('Corner radius').value).toBe('16');
    type('Content width', '1200');
    expect((screen.getByLabelText('Content width (slider)') as HTMLInputElement).value).toBe('1200');
  });

  it('refuses a bad color and a radius out of range, and disables Save with the reason', async () => {
    await open();
    type('Primary', 'blue');
    fireEvent.blur(input('Primary'));
    expect(await screen.findByText('Use a color like #2f5bea or #25e.')).toBeTruthy();
    expect(save().disabled).toBe(true);
    expect(save().title).toContain('Primary');
    type('Primary', '#2f5bea');
    type('Corner radius', '40');
    fireEvent.blur(input('Corner radius'));
    expect(await screen.findByText('Use a number from 0 to 24.')).toBeTruthy();
    expect(save().disabled).toBe(true);
    type('Corner radius', '12');
    expect(save().disabled).toBe(false);
  });

  it('updates the preview after a pause, not on every key, and not for an invalid color', async () => {
    await open();
    await waitFor(() => expect(frame().getAttribute('srcdoc')).toContain('#2f5bea'));
    const before = frame().getAttribute('srcdoc');
    type('Primary', '#123456');
    expect(frame().getAttribute('srcdoc')).toBe(before);
    await waitFor(() => expect(frame().getAttribute('srcdoc')).toContain('#123456'));
    const good = frame().getAttribute('srcdoc');
    type('Primary', '#12');
    await new Promise(r => setTimeout(r, 350));
    expect(frame().getAttribute('srcdoc')).toBe(good);
    expect(screen.getByText('Fix the highlighted values to see the preview.')).toBeTruthy();
  });

  it('warns about low contrast with the ratio, never blocks saving, and also checks the dark palette', async () => {
    const ctx = await open();
    expect(screen.queryByTestId('contrast-warnings')).toBeNull();
    type('Text', '#aaaaaa');
    const ratio = formatRatio(contrastRatio('#aaaaaa', '#ffffff'));
    expect(await screen.findByText(`Text on background has a contrast of ${ratio}:1 (at least 4.5:1 recommended)`)).toBeTruthy();
    expect(screen.getByText(/^Text on surface has a contrast of/)).toBeTruthy();
    expect(save().disabled).toBe(false);
    type('Dark: Text', '#333333');
    expect(await screen.findByText(/^Dark mode: text on background has a contrast of/)).toBeTruthy();
    fireEvent.click(save());
    await waitFor(() => expect(puts(ctx.site)).toHaveLength(1));
    // Dark palette off: only the light warnings remain
    await chooseOption('Dark mode', 'Off');
    expect(screen.queryByText(/^Dark mode: text on background/)).toBeNull();
    expect(screen.queryByLabelText('Dark: Text')).toBeNull();
  });

  it('saves only the theme, then reloads the site', async () => {
    const ctx = await open();
    expect(save().disabled).toBe(true);
    type('Corner radius', '4');
    await chooseOption('Spacing', 'Spacious');
    await chooseOption('Button style', 'Outline');
    fireEvent.click(save());
    await waitFor(() => expect(puts(ctx.site)).toHaveLength(1));
    expect(puts(ctx.site)[0].body).toEqual({ theme: { ...defaultTheme, radius: 4, scale: 'spacious', buttonStyle: 'outline' } });
    await waitFor(() => expect(ctx.fake.state.notices).toContainEqual({ message: 'Theme saved', kind: 'success' }));
    expect(ctx.site.calls.filter(c => c.method === 'GET' && c.path.endsWith('/sites/s1')).length).toBeGreaterThan(1);
    await waitFor(() => expect(save().disabled).toBe(true));
  });

  it('resets to the default theme', async () => {
    await open();
    type('Corner radius', '3');
    type('Primary', '#000000');
    fireEvent.click(screen.getByRole('button', { name: 'Reset to defaults' }));
    expect(input('Corner radius').value).toBe('10');
    expect(input('Primary').value).toBe('#2f5bea');
  });

  it('shows a server refusal under its field', async () => {
    await open(undefined, {
      override: (method: string, route: string) => (method === 'PUT' && route === '/sites/s1' ? json({ error: 'primary is too light', code: 'invalid_theme', field: 'colors.primary' }, 400) : undefined),
    });
    type('Primary', '#eeeeee');
    fireEvent.click(save());
    expect(await screen.findByText('primary is too light')).toBeTruthy();
    expect(input('Primary').getAttribute('aria-invalid')).toBe('true');
  });

  it('is read-only without the design permission', async () => {
    const ctx = await open(['site:read']);
    expect(screen.getByRole('note').textContent).toContain('design permission');
    expect(input('Primary').disabled).toBe(true);
    expect(input('Corner radius').disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Save theme' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reset to defaults' })).toBeNull();
    await waitFor(() => expect(frame().getAttribute('srcdoc')).toContain('A headline in the heading font'));
    expect(puts(ctx.site)).toHaveLength(0);
  });

  it('shows an error when the preview cannot load, with a retry', async () => {
    await open(undefined, { override: (method: string, route: string) => (route.endsWith('/bundle') ? json({ error: 'boom' }, 500) : undefined) });
    expect(await screen.findByText('The preview could not be shown')).toBeTruthy();
    expect(screen.getByRole('button', { name: /retry/i })).toBeTruthy();
    expect(save().disabled).toBe(true);
  });
});
