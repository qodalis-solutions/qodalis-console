import type { MenuItem, PageDocument } from './api';

/** What a new site starts from. */
export const STARTER_IDS = ['blank', 'landing', 'business', 'blog'] as const;
export type StarterId = (typeof STARTER_IDS)[number];

/** A page of a starter, as a plain document the engine validates (see `starters.test.ts`). `home` is the site's home page, which exists already. */
export interface StarterPage {
  /** The key menu items point at. */
  key: string;
  title: string;
  slug: string;
  document: PageDocument;
}

export interface StarterPlan {
  /** The home page's document (`home`'s title is "Home"). */
  home: PageDocument;
  /** The other pages, in the order of the menu. */
  pages: StarterPage[];
  /** The main menu: the home page and then every page of `pages` (empty: no menu). */
  menu: boolean;
  /** The documents of the default header and footer (null: the site keeps the built-in ones). `menuId` is the main menu's id. */
  header: ((menuId: string | null) => PageDocument) | null;
  footer: ((menuId: string | null) => PageDocument) | null;
}

const doc = (...blocks: PageDocument['blocks']): PageDocument => ({ version: 1, blocks });
const section = (id: string, background: 'none' | 'surface' | 'primary', ...children: PageDocument['blocks']): PageDocument['blocks'][number] => ({
  id, type: 'section', settings: { background, width: 'normal', padding: 'medium' }, children,
});
const url = (value: string) => ({ type: 'url' as const, url: value });

/** The header: the site's name as the logo, and the main menu. */
const headerOf = (name: string) => (menuId: string | null): PageDocument =>
  doc({
    id: 'header-row',
    type: 'container',
    settings: { direction: 'row', align: 'center', justify: 'between', wrap: true },
    children: [
      { id: 'header-logo', type: 'logo', settings: { text: name, size: 'medium' } },
      ...(menuId ? [{ id: 'header-menu', type: 'menu', settings: { menu: menuId, layout: 'bar', align: 'right' } }] : []),
    ],
  });

/** The footer: the main menu (when there is one) and a line of text. */
const footerOf = (name: string) => (menuId: string | null): PageDocument =>
  doc({
    id: 'footer-row',
    type: 'container',
    settings: { direction: 'column', align: 'center', justify: 'start', wrap: true },
    children: [
      ...(menuId ? [{ id: 'footer-menu', type: 'menu', settings: { menu: menuId, layout: 'inline', align: 'center' } }] : []),
      { id: 'footer-text', type: 'richText', settings: { body: `© ${name}. All rights reserved.`, align: 'center', width: 'normal' } },
    ],
  });

/** The starter `id` for a site called `name`. */
export function starterPlan(id: StarterId, name: string): StarterPlan {
  if (id === 'blank') return { home: doc(), pages: [], menu: false, header: null, footer: null };
  if (id === 'landing') {
    return {
      home: doc(
        { id: 'hero', type: 'hero', settings: { variant: 'centered', eyebrow: 'Welcome', title: name, text: 'Say in one or two sentences what you offer and who it is for. Visitors decide in seconds, so lead with the result they get.', primaryLabel: 'See how it works', primaryLink: url('#features'), secondaryLabel: 'Contact us', secondaryLink: url('#contact') } },
        section('features-section', 'none', {
          id: 'features',
          type: 'features',
          settings: { title: 'Why people choose us', text: 'Three short reasons.', columns: '3', items: [
            { icon: 'bolt', title: 'Fast to start', text: 'Get going in minutes: no long forms, no waiting for an answer.' },
            { icon: 'shield', title: 'Reliable', text: 'What we promise is what you get, every time.' },
            { icon: 'heart', title: 'Friendly', text: 'Real people answer when you write to us.' },
          ] },
        }),
        section('stats-section', 'surface', { id: 'stats', type: 'stats', settings: { variant: 'row', columns: '3', items: [{ value: '10k+', label: 'People served' }, { value: '99.9%', label: 'Uptime' }, { value: '24/7', label: 'Support' }] } }),
        { id: 'cta', type: 'cta', settings: { variant: 'centered', title: 'Ready to start?', text: 'Tell visitors what to do next, in one sentence.', primaryLabel: 'Get in touch', primaryLink: url('mailto:hello@example.com'), style: 'band', anchor: 'contact' } },
      ),
      pages: [],
      menu: false,
      header: headerOf(name),
      footer: footerOf(name),
    };
  }
  if (id === 'business') {
    return {
      home: doc(
        { id: 'hero', type: 'hero', settings: { variant: 'centered', eyebrow: 'Welcome', title: `${name}: work that holds up`, text: 'We help small teams plan, build and run what matters to them, with clear prices and people you can call.', primaryLabel: 'Our services', primaryLink: url('/services'), secondaryLabel: 'Get in touch', secondaryLink: url('/contact') } },
        section('services-section', 'none', {
          id: 'services',
          type: 'features',
          settings: { title: 'What we do', columns: '3', items: [
            { icon: 'chart', title: 'Plan', text: 'We turn a goal into a plan with dates, owners and a price.' },
            { icon: 'code', title: 'Build', text: 'We make it, show you progress every week and fix what is wrong.' },
            { icon: 'users', title: 'Run', text: 'We stay on after launch so that it keeps working.' },
          ] },
        }),
        section('stats-section', 'surface', { id: 'stats', type: 'stats', settings: { variant: 'cards', columns: '3', items: [{ value: '15 years', label: 'In business' }, { value: '300+', label: 'Projects delivered' }, { value: '4.9/5', label: 'Average rating' }] } }),
        { id: 'testimonials', type: 'testimonials', settings: { title: 'What clients say', variant: 'cards', columns: '2', items: [
          { quote: 'They told us what it would cost and what it would not do. Then they did exactly that.', name: 'Maria Ionescu', role: 'Owner, Ionescu Bakery' },
          { quote: 'Our questions got answers the same day, every time.', name: 'Daniel Ford', role: 'Operations lead, Ford & Sons' },
        ] } },
        { id: 'cta', type: 'cta', settings: { variant: 'centered', title: 'Tell us what you need', text: 'A short message is enough: we answer within one working day.', primaryLabel: 'Contact us', primaryLink: url('/contact'), style: 'band' } },
      ),
      pages: [
        {
          key: 'services', title: 'Services', slug: 'services',
          document: doc(
            { id: 'title', type: 'heading', settings: { text: 'Services', level: '2', align: 'left' } },
            { id: 'intro', type: 'richText', settings: { body: 'Three ways to work with us. Every one starts with a short call and a written offer.', align: 'left', width: 'normal' } },
            { id: 'plans', type: 'pricing', settings: { variant: 'cards', title: 'Packages', plans: [
              { name: 'Plan', price: '€900', period: 'one time', description: 'A written plan you can take anywhere.', features: 'Workshop with your team\nPlan with dates and prices\nRisk list', buttonLabel: 'Ask about Plan', buttonLink: url('/contact'), highlighted: false },
              { name: 'Build', price: '€4,500', period: 'per month', description: 'A team that builds what the plan says.', features: 'Weekly demo\nFixed team\nSource code is yours', buttonLabel: 'Ask about Build', buttonLink: url('/contact'), highlighted: true },
              { name: 'Run', price: '€600', period: 'per month', description: 'We keep it healthy after launch.', features: 'Monitoring\nUpdates and fixes\nSame-day answers', buttonLabel: 'Ask about Run', buttonLink: url('/contact'), highlighted: false },
            ] } },
            { id: 'faq', type: 'faq', settings: { variant: 'accordion', title: 'Questions', items: [
              { question: 'How long does a project take?', answer: 'Most projects take between six and twelve weeks. The plan gives you a date before you commit.' },
              { question: 'Can we change our mind later?', answer: 'Yes. Plans are monthly and you can stop with one month of notice.' },
            ] } },
          ),
        },
        {
          key: 'about', title: 'About', slug: 'about',
          document: doc(
            { id: 'title', type: 'heading', settings: { text: `About ${name}`, level: '2', align: 'left' } },
            { id: 'story', type: 'richText', settings: { body: `${name} started as two people and a shared desk. Today we are a small team that still answers its own phone.\n\nWe keep the team small on purpose: you always know who is working on your project, and they know you.`, align: 'left', width: 'normal' } },
            { id: 'team', type: 'team', settings: { variant: 'cards', title: 'The team', columns: '3', items: [
              { name: 'Elena Popescu', role: 'Founder', text: 'Plans the work and keeps it honest.' },
              { name: 'Tom Becker', role: 'Lead engineer', text: 'Builds it and explains how it works.' },
              { name: 'Aisha Khan', role: 'Client care', text: 'Answers the phone, usually before it rings twice.' },
            ] } },
          ),
        },
        {
          key: 'contact', title: 'Contact', slug: 'contact',
          document: doc(
            { id: 'title', type: 'heading', settings: { text: 'Contact', level: '2', align: 'left' } },
            { id: 'details', type: 'richText', settings: { body: 'Write to **hello@example.com** or call **+00 000 000 000**, Monday to Friday, 9:00 to 17:00.\n\nReplace this text with your own details and, if you like, add a contact form from the block list.', align: 'left', width: 'normal' } },
          ),
        },
      ],
      menu: true,
      header: headerOf(name),
      footer: footerOf(name),
    };
  }
  // blog
  return {
    home: doc(
      { id: 'hero', type: 'hero', settings: { variant: 'minimal', title: name, text: 'Notes on what we are learning, written for people who like to read to the end.' } },
      section('posts-section', 'none', { id: 'posts', type: 'cards', settings: { variant: 'horizontal', title: 'Latest posts', columns: '2', style: 'outlined', items: [
        { title: 'Hello, world', text: 'Why this blog exists and what to expect from it.', linkLabel: 'Read the post', link: url('/hello-world') },
        { title: 'How we write', text: 'Short sentences, one idea per paragraph, and an example every time.', linkLabel: 'Read the post', link: url('/how-we-write') },
      ] } }),
      { id: 'cta', type: 'cta', settings: { variant: 'minimal', title: 'Want the next post in your inbox?', text: 'Write to hello@example.com and we will add you to the list.', style: 'card' } },
    ),
    pages: [
      {
        key: 'hello', title: 'Hello, world', slug: 'hello-world',
        document: doc(
          { id: 'title', type: 'heading', settings: { text: 'Hello, world', level: '2', align: 'left' } },
          { id: 'body', type: 'richText', settings: { body: 'This is the first post. Edit it, or delete it and write your own.\n\nA good post answers one question. State the question in the first paragraph, answer it in the second, and then give an example.', align: 'left', width: 'narrow' } },
        ),
      },
      {
        key: 'write', title: 'How we write', slug: 'how-we-write',
        document: doc(
          { id: 'title', type: 'heading', settings: { text: 'How we write', level: '2', align: 'left' } },
          { id: 'body', type: 'richText', settings: { body: 'Short sentences. One idea per paragraph. An example every time.\n\n> If you cannot say it in a sentence, you do not know it yet.', align: 'left', width: 'narrow' } },
        ),
      },
      {
        key: 'about', title: 'About', slug: 'about',
        document: doc(
          { id: 'title', type: 'heading', settings: { text: `About ${name}`, level: '2', align: 'left' } },
          { id: 'body', type: 'richText', settings: { body: `${name} is written by a small group of people who like to explain things. Tell your readers who you are and why you write.`, align: 'left', width: 'normal' } },
        ),
      },
    ],
    menu: true,
    header: headerOf(name),
    footer: footerOf(name),
  };
}

/** The items of the main menu: Home and then each page of the plan (`ids`: page ids by key). The posts of a blog stay out of the menu. */
export function menuItems(plan: StarterPlan, homeId: string, ids: Record<string, string>, id: StarterId): MenuItem[] {
  const skip = id === 'blog' ? ['hello', 'write'] : [];
  return [
    { label: 'Home', link: { type: 'page', pageId: homeId } },
    ...plan.pages.filter(p => !skip.includes(p.key)).map(p => ({ label: p.title, link: { type: 'page' as const, pageId: ids[p.key] } })),
  ];
}
