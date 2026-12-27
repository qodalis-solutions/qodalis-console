import { Navigate, useLocation } from 'react-router';

/** `/config` (with its query string and hash: provider, section, search, paging) is now the Configuration tab of the System page. */
export default function ConfigRedirect() {
  const { search, hash } = useLocation();
  return <Navigate to={`/system/config${search}${hash}`} replace />;
}
