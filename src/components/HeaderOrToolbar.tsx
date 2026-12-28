import type { ReactNode } from 'react';
import PageHeader from './PageHeader';

/**
 * A page's header, or, when the page is a tab of another one (`embedded`), a row with its description and its actions:
 * the tab bar already says where the person is, so the page does not repeat a title.
 */
export default function HeaderOrToolbar({ embedded, title, subtitle, actions }: { embedded: boolean; title: string; subtitle?: string; actions?: ReactNode }) {
  if (!embedded) return <PageHeader title={title} subtitle={subtitle} actions={actions} />;
  if (!subtitle && !actions) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
      <p className="min-w-0 flex-1 text-sm text-muted">{subtitle}</p>
      {actions}
    </div>
  );
}
