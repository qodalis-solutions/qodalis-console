import './styles.css';
import { LOCALES, createTranslations, defineExtension, type PaletteEntry } from '@qodalis/console-kit';
import AiPage from './AiPage';
import AssistantPanel from './AssistantPanel';
import { SERVER_PLUGIN } from './serverPlugin';
import { messages } from './messages';

/** The panel's label in every language the Console has. */
const labels = Object.fromEntries(LOCALES.map(({ code }) => [code, createTranslations(messages, code).t('ai.panelLabel')]));

/** The palette: the page's two tabs (the panel opens with its shortcut, which the palette's shortcut sheet lists). */
async function entries(context: { language: string }): Promise<PaletteEntry[]> {
  const t = createTranslations(messages, context.language).t;
  return [
    { id: 'history', label: `${t('ai.title')}: ${t('ai.tab.history')}`, path: '/' },
    { id: 'usage', label: `${t('ai.title')}: ${t('ai.tab.usage')}`, path: '/?tab=usage' },
  ];
}

/**
 * The AI assistant: a panel on every page (Mod+J) and the page `/x/ai` with History and Usage. It keeps its menu entry
 * though it registers a panel: History and Usage live on the page.
 */
export default defineExtension(AiPage, {
  serverPlugin: SERVER_PLUGIN,
  panel: { label: labels.en, labels, icon: '✨', shortcut: 'mod+j', component: AssistantPanel },
  palette: entries,
});
