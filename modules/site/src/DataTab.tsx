import CollectionsView from './CollectionsView';
import DatasetsView from './DatasetsView';
import type { TabProps } from './SitePanel';

/** What the site may show from the database: the collections it may use (everyone reads; `site:admin` changes) and the data sets (`site:admin`). */
export default function DataTab({ site, can, reloadSite }: TabProps) {
  return (
    <div className="space-y-8 max-w-4xl">
      <CollectionsView site={site} can={can} reloadSite={reloadSite} />
      {can.admin && <DatasetsView />}
    </div>
  );
}
