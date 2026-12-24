import type { ReactNode } from 'react';
import AppLogo from '../../components/AppLogo';
import { useAppName } from '../../hooks/useAppName';

/** The small centred card of a full-page message (no navigation, no shell). */
export default function FullPageCard({ children }: { children: ReactNode }) {
  const appName = useAppName();
  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-md bg-surface border border-border rounded-xl p-6 sm:p-8">
        <div className="flex items-center gap-3 mb-6">
          <AppLogo size={40} />
          <h1 className="text-xl font-bold text-heading">{appName}</h1>
        </div>
        {children}
      </div>
    </div>
  );
}
