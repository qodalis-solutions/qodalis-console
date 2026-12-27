import { useEffect, useState, type ReactNode } from 'react';

/** Shows `initial`, and whatever the test hands to the function `onReady` got, in the same mount (so state is kept). */
export default function TestHost({ initial, onReady }: { initial: ReactNode; onReady: (show: (node: ReactNode) => void) => void }) {
  const [node, set] = useState(initial);
  useEffect(() => onReady(set), [onReady]);
  return <>{node}</>;
}
