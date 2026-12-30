import type { PageSeo } from '../api';

export const SEO_TITLE_MAX = 70;
export const SEO_DESCRIPTION_MAX = 160;

const length = (text: string) => [...text].length;

/** A canonical URL is empty or an absolute http(s) address. */
export function validCanonical(url: string): boolean {
  const text = url.trim();
  if (!text) return true;
  if (!/^https?:\/\//i.test(text)) return false;
  try {
    return !!new URL(text).host;
  } catch {
    return false;
  }
}

export interface SeoProblems {
  title: boolean;
  description: boolean;
  canonicalUrl: boolean;
}

/** What is wrong with the SEO fields (the lengths count code points). */
export const seoProblems = Object.assign(
  (seo: PageSeo): SeoProblems => ({
    title: length(seo.title) > SEO_TITLE_MAX,
    description: length(seo.description) > SEO_DESCRIPTION_MAX,
    canonicalUrl: !validCanonical(seo.canonicalUrl),
  }),
  {
    any: (problems: SeoProblems) => problems.title || problems.description || problems.canonicalUrl,
    count: (problems: SeoProblems) => Number(problems.title) + Number(problems.description) + Number(problems.canonicalUrl),
  },
);

export const countOf = length;
