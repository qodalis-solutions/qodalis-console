import type { ReactNode } from 'react';
import { useKitText } from '../i18n/text';
import { useOptionalConsole } from './defineExtension';
import { serverPluginMarketplaceHref } from './serverPluginApi';

/** The permission that installs plugins (the Plugins page's own). */
export const INSTALL_PLUGINS_PERMISSION = 'console:install';

export interface PluginRequiredProps {
    /** The plugin's id in the plugin store (`flows`): the Plugins page opens on it. */
    plugin: string;
    /** Its name as the sentences say it (`Flows`). */
    name: string;
    /** `missing`: not installed (offer it); `noAccess`: installed, but the person may not use it. */
    state: 'missing' | 'noAccess';
    /** What the optional integration gives: a heading, shown above the text (not in `compact`). */
    title?: ReactNode;
    /** What it does, in a sentence or two. */
    text: ReactNode;
    /** Examples of what it does, as a short list (not in `compact`). */
    starters?: readonly string[];
    /** One line: the text with the link or the note after it, no frame. */
    compact?: boolean;
    className?: string;
}

/**
 * The offer an optional integration leaves where it would be: what the plugin does and, when the person may install plugins
 * (`console:install`), a button opening the plugin store on it; otherwise "Ask an administrator to install it". When the plugin is
 * installed but the person has no access, a plain note. Any module can use it.
 */
export function PluginRequired({ plugin, name, state, title, text, starters, compact = false, className = '' }: PluginRequiredProps) {
    const { t } = useKitText();
    const hasPermission = useOptionalConsole()?.hasPermission;
    const canInstall = hasPermission ? hasPermission(INSTALL_PLUGINS_PERMISSION) : false;
    const action = state === 'noAccess'
        ? <p role="note" className="text-xs text-muted">{t('pluginRequiredNoAccess', { plugin: name })}</p>
        : canInstall
            ? (
                <a
                    href={serverPluginMarketplaceHref(plugin)}
                    className={compact
                        ? 'text-xs text-primary underline underline-offset-2 hover:text-primary/80'
                        : 'inline-flex items-center px-3 py-1.5 text-sm rounded-lg bg-primary text-on-primary hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary'}
                >
                    {t('pluginRequiredInstall', { plugin: name })}
                </a>
            )
            : <p role="note" className="text-xs text-muted">{t('pluginRequiredAsk', { plugin: name })}</p>;
    if (compact) {
        return (
            <p data-testid="plugin-required" data-state={state} className={`text-xs text-muted flex flex-wrap items-center gap-x-2 ${className}`}>
                {state === 'missing' && <span>{text}</span>}
                {action}
            </p>
        );
    }
    return (
        <div data-testid="plugin-required" data-state={state} className={`rounded-xl border border-border bg-surface p-5 sm:p-6 max-w-2xl space-y-3 ${className}`}>
            {title && state === 'missing' && <h3 className="text-base font-semibold text-heading">{title}</h3>}
            {state === 'missing' && <p className="text-sm text-muted">{text}</p>}
            {state === 'missing' && starters && starters.length > 0 && (
                <ul className="list-disc pl-5 text-sm text-text space-y-0.5">{starters.map(s => <li key={s}>{s}</li>)}</ul>
            )}
            {action}
        </div>
    );
}
