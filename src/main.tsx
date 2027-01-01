import { languageReady } from './i18n/preload';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import '@qodalis/react-cli/styles.css';
import App from './App';
import { I18nProvider } from './i18n';
import './index.css';
import { DEFAULT_THEME, applyConsoleTheme, fetchThemeDocument, resolveTheme } from './theme';
import { applyBranding, resolveBranding } from './branding';
import { consumeFragmentToken, guardRestoredPages } from './api/signIn';
import { copyStoredPreferences } from './upgrade/copyStoredPreferences';
import { provideLazyCodeEditorHost } from '../kit/src/components/code/provideHost';

// Derived from vite's `base` so the router can't drift from the deploy path.
const basename = import.meta.env.BASE_URL.replace(/\/+$/, '');

// The code editor for modules (CodeMirror, its own chunk, loaded when the first module mounts one)
provideLazyCodeEditorHost();

// Preferences stored under the names of Console 3.0 move to the new names once, before anything reads them
copyStoredPreferences();

// Host handoff (`#token=…`): store the host's token and drop it from the URL before anything
// else reads the location or renders.
consumeFragmentToken();
guardRestoredPages();

// Defaults first, in the viewer's saved scheme (Device, Light or Dark: it wins over the server's
// mode), then the server's color scheme and branding (admin plugin `Theme` and `Branding`
// options) before the first render, so the page never paints in the wrong colors or under the
// wrong name. Done here, not in an inline script in index.html, so a host's CSP cannot block it.
applyConsoleTheme(DEFAULT_THEME);
const theme = fetchThemeDocument(`${import.meta.env.BASE_URL}theme.json`).then(doc => {
  applyConsoleTheme(resolveTheme(doc));
  applyBranding(resolveBranding(doc));
});
// A language that fails to load leaves the Console in English (the provider picks a loaded language)
Promise.allSettled([theme, languageReady]).then(render);

function render() {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <I18nProvider>
        <BrowserRouter basename={basename}>
          <App />
        </BrowserRouter>
      </I18nProvider>
    </StrictMode>,
  );
}
