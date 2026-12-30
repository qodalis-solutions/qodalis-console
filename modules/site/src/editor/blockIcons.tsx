import type { ReactNode } from 'react';

/** 16 px outline glyphs, one per kind of block (24-unit grid, 1.75 stroke), drawn in the current text colour. */
const GLYPHS: Record<string, ReactNode> = {
  frame: <><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M3 9h18" /></>,
  box: <rect x="4" y="4" width="16" height="16" rx="2.5" strokeDasharray="3 2.5" />,
  columns: <><rect x="3" y="4" width="8" height="16" rx="2" /><rect x="13" y="4" width="8" height="16" rx="2" /></>,
  grid: <><rect x="3" y="3" width="8" height="8" rx="1.8" /><rect x="13" y="3" width="8" height="8" rx="1.8" /><rect x="3" y="13" width="8" height="8" rx="1.8" /><rect x="13" y="13" width="8" height="8" rx="1.8" /></>,
  spacer: <><path d="M12 4v16M8 7l4-3 4 3M8 17l4 3 4-3" /></>,
  hero: <><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M7 10h10M7 14h6" /></>,
  text: <path d="M4 6h16M4 10h16M4 14h16M4 18h9" />,
  heading: <path d="M6 5v14M18 5v14M6 12h12" />,
  image: <><rect x="3" y="4" width="18" height="16" rx="2.5" /><circle cx="9" cy="10" r="1.6" /><path d="m4 18 5-5 4 4 3-3 4 4" /></>,
  gallery: <><rect x="3" y="3" width="11" height="11" rx="2" /><rect x="16" y="3" width="5" height="11" rx="1.5" /><rect x="3" y="16" width="5" height="5" rx="1.5" /><rect x="10" y="16" width="11" height="5" rx="1.5" /></>,
  video: <><rect x="3" y="5" width="18" height="14" rx="3" /><path d="m10 9.5 5 2.5-5 2.5z" /></>,
  cards: <><rect x="3" y="5" width="11" height="14" rx="2" /><path d="M17 8h4M17 12h4M17 16h4" /></>,
  list: <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />,
  button: <><rect x="3" y="8" width="18" height="8" rx="4" /><path d="M9 12h6" /></>,
  quote: <><path d="M9 7c-3 0-5 2-5 5v5h5v-5H6c0-2 1-3 3-3zM19 7c-3 0-5 2-5 5v5h5v-5h-3c0-2 1-3 3-3z" /></>,
  table: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18M3 15h18M9 5v14" /></>,
  tabs: <><path d="M3 8h6l1-3h6l1 3h4v11H3z" /></>,
  carousel: <><rect x="6" y="5" width="12" height="14" rx="2" /><path d="m3 10-1 2 1 2M21 10l1 2-1 2" /></>,
  steps: <><circle cx="5" cy="6" r="2" /><circle cx="5" cy="18" r="2" /><path d="M5 8v8M11 6h9M11 18h9" /></>,
  people: <><circle cx="9" cy="8" r="3" /><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6M16 6a3 3 0 0 1 0 6M18 14c2 .7 3 2.6 3 6" /></>,
  banner: <><rect x="3" y="6" width="18" height="12" rx="2.5" /><path d="M7 12h7M17 12h.01" /></>,
  path: <path d="M4 12h4M10 12h4M16 12h4M8 9l3 3-3 3" />,
  link: <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  logo: <><path d="M12 3 20 8v8l-8 5-8-5V8z" /><circle cx="12" cy="12" r="2.5" /></>,
  shared: <><rect x="3" y="4" width="14" height="12" rx="2" /><path d="M7 20h14V8" /></>,
  data: <><ellipse cx="12" cy="6" rx="8" ry="3" /><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" /></>,
  form: <><rect x="4" y="3" width="16" height="18" rx="2.5" /><path d="M8 8h8M8 12h8M8 16h4" /></>,
  stats: <path d="M5 20V10M12 20V4M19 20v-7" />,
  faq: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17h.01" /></>,
  price: <><path d="M4 4h8l8 8-8 8-8-8z" /><circle cx="8.5" cy="8.5" r="1.3" /></>,
  star: <path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L3.2 9.4l6.1-.8z" />,
  logos: <><rect x="3" y="9" width="5" height="6" rx="1.5" /><rect x="9.5" y="9" width="5" height="6" rx="1.5" /><rect x="16" y="9" width="5" height="6" rx="1.5" /></>,
  action: <><path d="M5 12h12M13 7l5 5-5 5" /></>,
  divider: <path d="M3 12h18" />,
  social: <><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="6" r="2.5" /><circle cx="18" cy="18" r="2.5" /><path d="m8.2 10.8 7.6-3.6M8.2 13.2l7.6 3.6" /></>,
  generic: <rect x="4" y="4" width="16" height="16" rx="3" />,
};

/** Block type → glyph. A type the table does not know (a block a plugin added) gets the generic one. */
const BY_TYPE: Record<string, keyof typeof GLYPHS> = {
  section: 'frame', container: 'box', columns: 'columns', grid: 'grid', spacer: 'spacer',
  hero: 'hero', richText: 'text', heading: 'heading', image: 'image', gallery: 'gallery', video: 'video',
  cards: 'cards', features: 'grid', cta: 'action', pricing: 'price', faq: 'faq', testimonials: 'quote', logos: 'logos', stats: 'stats',
  buttons: 'button', divider: 'divider', iconList: 'list', quote: 'quote', table: 'table', tabs: 'tabs', carousel: 'carousel',
  steps: 'steps', team: 'people', banner: 'banner', breadcrumbs: 'path', social: 'social', menu: 'menu', logo: 'logo', shared: 'shared',
  'data-list': 'data', 'data-text': 'text', 'data-image': 'image', form: 'form',
};

export function blockIconName(type: string): string {
  return BY_TYPE[type] ?? 'generic';
}

/** The icon of a block type, 16 px by default, decorative (`aria-hidden`). */
export function BlockIcon({ type, size = 16, className = '' }: { type: string; size?: number; className?: string }) {
  return (
    <svg
      aria-hidden
      data-icon={blockIconName(type)}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
    >
      {GLYPHS[blockIconName(type)]}
    </svg>
  );
}
