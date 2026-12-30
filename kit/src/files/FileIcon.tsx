import type { ReactNode } from 'react';
import type { FileKindName } from './kinds';

const svg = (size: number, children: ReactNode) => (
  <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
    {children}
  </svg>
);

const PAGE = <path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z M14 3v5h5" />;

const GLYPHS: Record<FileKindName, ReactNode> = {
  directory: <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
  image: <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="1.6" /><path d="M21 16l-5-5-8 9" /></>,
  video: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M10 9.5v5l4.5-2.5z" /></>,
  audio: <><path d="M9 18V6l10-2v12" /><circle cx="6.5" cy="18" r="2.5" /><circle cx="16.5" cy="16" r="2.5" /></>,
  font: <><path d="M5 20l6-16 6 16M7.5 14h7" /></>,
  pdf: <>{PAGE}<path d="M9 15h1.5a1.5 1.5 0 0 0 0-3H9v5M14 12v5h1.2a2 2 0 0 0 0-5z" strokeWidth="1.3" /></>,
  markdown: <>{PAGE}<path d="M9 17v-4l1.5 2 1.5-2v4M15 13v4m-1-1l1 1 1-1" strokeWidth="1.3" /></>,
  text: <>{PAGE}<path d="M9 12h6M9 15h6M9 18h4" /></>,
  archive: <>{PAGE}<path d="M11 8v1m0 2v1m0 2v1m0 2v1" /></>,
  binary: <>{PAGE}<path d="M9 13h.01M12 13h.01M15 13h.01M9 17h.01M12 17h.01M15 17h.01" strokeWidth="2.4" /></>,
};

/** The icon of a kind of entry, drawn in the current text color (`directory` takes the accent). */
export function FileIcon({ kind, size = 18, className = '' }: { kind: FileKindName; size?: number; className?: string }) {
  return <span className={`inline-flex ${kind === 'directory' ? 'text-accent' : 'text-muted'} ${className}`}>{svg(size, GLYPHS[kind])}</span>;
}
