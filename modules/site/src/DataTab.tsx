import { useCallback, useState } from 'react';
import CollectionsView from './CollectionsView';
import DatasetsView from './DatasetsView';
import { invalidateSiteData } from './pickers/data';
import { Screen } from './layout';
import type { TabProps } from './SitePanel';

/** What the site may show from the database: the collections it may use (everyone reads; `site:admin` changes) and the data sets (`site:admin`). */
export default function DataTab({ site, can, reloadSite }: TabProps) {
  // A data set is a collection too: after any change to one, the collections above are read again
  const [version, setVersion] = useState(0);
  const changed = useCallback(() => {
    invalidateSiteData(site.id, 'collections');
    setVersion(n => n + 1);
  }, [site.id]);
  return (
    <Screen width="list" gap="sections">
      <CollectionsView site={site} can={can} reloadSite={reloadSite} version={version} />
      {can.admin && <DatasetsView onChanged={changed} />}
    </Screen>
  );
}
