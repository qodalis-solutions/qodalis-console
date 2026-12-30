import { useConsole } from '@qodalis/console-kit';
import type { PartUsage } from './api';
import { useI18n } from './i18n';
import { editorPath, partEditorUrl, sitePath } from './siteView';
import { LINK } from './ui';

/**
 * Where a part is used (GET /parts/{id}/usage and the 409 `in_use` of its delete): pages with a link to their editor
 * (and what they use it as), other parts with a link to the part editor, the site's own fields with a link to Settings.
 */
export default function PartUsageList({ usage, siteId, onNavigate }: { usage: PartUsage; siteId: string; onNavigate?: () => void }) {
  const { t, tOr } = useI18n();
  const { navigate } = useConsole();
  const go = (path: string) => {
    onNavigate?.();
    navigate(path);
  };
  return (
    <ul className="space-y-1 text-sm" aria-label={t('site.design.usage.label')}>
      {usage.pages.map(page => (
        <li key={`page:${page.id}`}>
          <button type="button" className={`${LINK} text-left`} onClick={() => go(editorPath(siteId, page.id))}>{page.title || page.path}</button>{' '}
          <span className="text-xs text-muted">{page.path}</span>
          {!!page.uses?.length && <span className="text-xs text-subtle">{' · '}{page.uses.map(use => tOr(`site.design.usage.use.${use}`, use)).join(', ')}</span>}
        </li>
      ))}
      {usage.parts.map(part => (
        <li key={`part:${part.id}`}>
          <button type="button" className={`${LINK} text-left`} onClick={() => go(partEditorUrl(siteId, part.id))}>{part.name}</button>{' '}
          <span className="text-xs text-muted">{tOr(`site.design.kind.${part.kind}`, part.kind)}</span>
        </li>
      ))}
      {usage.siteFields.map(field => (
        <li key={`field:${field}`}>
          <button type="button" className={`${LINK} text-left`} onClick={() => go(sitePath(siteId, 'settings'))}>{tOr(`site.design.usage.siteField.${field}`, field)}</button>
        </li>
      ))}
    </ul>
  );
}
