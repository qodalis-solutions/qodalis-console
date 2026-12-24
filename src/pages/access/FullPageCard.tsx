import type { ReactNode } from 'react';
import AuthShell from '../../components/AuthShell';

/** The small centred card of a full-page message (no navigation, no shell). */
export default function FullPageCard({ children }: { children: ReactNode }) {
  return <AuthShell subtitle={null} wide>{children}</AuthShell>;
}
