import { Navigate, useLocation } from 'react-router';

/** `/cache` (with its query string) is now the Cache tab of the System page. */
export default function CacheRedirect() {
  const { search } = useLocation();
  return <Navigate to={`/system/cache${search}`} replace />;
}
