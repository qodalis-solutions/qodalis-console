import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

/** As the index file has them (tools/build-search-index.mjs): per page the sections [fragment, heading, text]. */
interface IndexFile {
    v: number;
    pages: { r: string; t: string; s: [string, string, string][] }[];
}

interface Section {
    fragment: string;
    heading: string;
    text: string;
    /** Lower-cased and without accents, character for character as long as the original. */
    foldedHeading: string;
    foldedText: string;
    words: Set<string>;
    headingWords: Set<string>;
}

interface Page {
    route: string;
    title: string;
    foldedTitle: string;
    titleWords: Set<string>;
    sections: Section[];
}

/** A piece of text and whether a searched word is in it (shown marked). */
export interface Segment {
    text: string;
    mark: boolean;
}

export interface SearchHit {
    route: string;
    fragment: string;
    heading: Segment[];
    excerpt: Segment[];
}

export interface SearchGroup {
    route: string;
    title: Segment[];
    hits: SearchHit[];
}

const WORD = /[\p{L}\p{N}]+/gu;
/** Scripts written without spaces between words: matched anywhere in the text, not on word starts. */
const UNSPACED = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
const MAX_PAGES = 8;
const MAX_HITS_PER_PAGE = 3;
const EXCERPT_LENGTH = 150;

/**
 * Folds a text for matching: lower case and no diacritics, one output character per input character (so positions in
 * the folded text are positions in the original).
 */
export function fold(text: string): string {
    let out = '';
    for (const ch of text) {
        // Only the accents go (é -> e); a Hangul syllable would decompose into jamo, so it stays as it is
        const plain = ch.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
        const lower = ch.toLowerCase();
        out += plain.length === ch.length ? plain : lower.length === ch.length ? lower : ch;
    }
    return out;
}

const wordsOf = (folded: string): string[] => folded.match(WORD) ?? [];

/** Does a word of the text answer a searched word? A searched word is a start of the word (and the word itself). */
function matches(token: string, words: Set<string>): boolean {
    if (words.has(token)) return true;
    for (const w of words) if (w.startsWith(token)) return true;
    return false;
}

/** The docs search: a client-side index per language, built at build time and fetched on first use. */
@Injectable({ providedIn: 'root' })
export class SearchService {
    /** Whether the search dialog is open (the dialog, the nav button, the drawer and the keys share it). */
    readonly isOpen = signal(false);

    private readonly http = inject(HttpClient);
    private readonly loaded = new Map<string, Promise<Page[]>>();

    open(): void {
        this.isOpen.set(true);
    }

    close(): void {
        this.isOpen.set(false);
    }

    /** The pages to search in a language: the English ones, replaced by the translated bodies where there are some. */
    pages(lang: string): Promise<Page[]> {
        let pages = this.loaded.get(lang);
        if (!pages) {
            pages = this.load(lang);
            this.loaded.set(lang, pages);
            // A failure is not remembered: the next opening tries again
            pages.catch(() => this.loaded.delete(lang));
        }
        return pages;
    }

    search(pages: Page[], query: string): SearchGroup[] {
        const tokens = wordsOf(fold(query));
        if (!tokens.length) return [];
        const hits: { page: Page; section: Section; score: number; order: number }[] = [];
        for (const page of pages) {
            page.sections.forEach((section, order) => {
                const score = this.score(page, section, order, tokens);
                if (score > 0) hits.push({ page, section, score, order });
            });
        }
        const byPage = new Map<Page, typeof hits>();
        for (const hit of hits) byPage.set(hit.page, [...(byPage.get(hit.page) ?? []), hit]);
        return [...byPage.entries()]
            .map(([page, list]) => ({
                page,
                best: Math.max(...list.map((h) => h.score)),
                list: list.sort((a, b) => b.score - a.score || a.order - b.order).slice(0, MAX_HITS_PER_PAGE),
            }))
            .sort((a, b) => b.best - a.best || a.page.route.localeCompare(b.page.route))
            .slice(0, MAX_PAGES)
            .map(({ page, list }) => ({
                route: page.route,
                title: this.mark(page.title, page.foldedTitle, tokens),
                hits: list.map(({ section }) => ({
                    route: page.route,
                    fragment: section.fragment,
                    heading: this.mark(section.heading || page.title, section.foldedHeading || page.foldedTitle, tokens),
                    excerpt: this.excerpt(section, tokens),
                })),
            }));
    }

    /**
     * 0 when a word is missing from the page title, the heading and the text together, or when the section itself
     * (heading or text) has none of the words and is not the page's start; else title > heading > text.
     */
    private score(page: Page, section: Section, order: number, tokens: string[]): number {
        let score = 0;
        let own = false;
        for (const token of tokens) {
            const unspaced = UNSPACED.test(token);
            const inTitle = unspaced ? page.foldedTitle.includes(token) : matches(token, page.titleWords);
            const inHeading = unspaced ? section.foldedHeading.includes(token) : matches(token, section.headingWords);
            const inText = unspaced ? section.foldedText.includes(token) : matches(token, section.words);
            if (!inTitle && !inHeading && !inText) return 0;
            own ||= inHeading || inText;
            score += (inTitle ? 30 : 0) + (inHeading ? 12 : 0) + (inText ? 2 : 0);
        }
        return own || order === 0 ? score : 0;
    }

    /** About EXCERPT_LENGTH characters around the first searched word in the section's text, the words marked. */
    private excerpt(section: Section, tokens: string[]): Segment[] {
        const folded = section.foldedText;
        let first = -1;
        for (const token of tokens) {
            const at = this.find(folded, token, 0);
            if (at >= 0 && (first < 0 || at < first)) first = at;
        }
        let start = first < 0 ? 0 : Math.max(0, first - 40);
        if (start > 0) {
            const space = folded.indexOf(' ', start);
            if (space >= 0 && space < first) start = space + 1;
        }
        let end = Math.min(folded.length, start + EXCERPT_LENGTH);
        if (end < folded.length) {
            const space = folded.lastIndexOf(' ', end);
            if (space > start + 40) end = space;
        }
        const segments = this.mark(section.text.slice(start, end), folded.slice(start, end), tokens);
        if (start > 0) segments.unshift({ text: '… ', mark: false });
        if (end < folded.length) segments.push({ text: ' …', mark: false });
        return segments;
    }

    /** Index of the first word of the text that starts with the token (anywhere for unspaced scripts). */
    private find(folded: string, token: string, from: number): number {
        if (UNSPACED.test(token)) return folded.indexOf(token, from);
        let at = folded.indexOf(token, from);
        while (at >= 0) {
            if (at === 0 || !/[\p{L}\p{N}]/u.test(folded[at - 1])) return at;
            at = folded.indexOf(token, at + 1);
        }
        return -1;
    }

    /** Splits a text into segments, marking the searched words (positions come from the folded twin of the text). */
    private mark(text: string, folded: string, tokens: string[]): Segment[] {
        const ranges: [number, number][] = [];
        for (const token of tokens) {
            for (let at = this.find(folded, token, 0); at >= 0; at = this.find(folded, token, at + token.length)) {
                ranges.push([at, at + token.length]);
            }
        }
        ranges.sort((a, b) => a[0] - b[0]);
        const segments: Segment[] = [];
        let cursor = 0;
        for (const [from, to] of ranges) {
            if (from < cursor) continue;
            if (from > cursor) segments.push({ text: text.slice(cursor, from), mark: false });
            segments.push({ text: text.slice(from, to), mark: true });
            cursor = to;
        }
        if (cursor < text.length) segments.push({ text: text.slice(cursor), mark: false });
        return segments;
    }

    private async load(lang: string): Promise<Page[]> {
        const fetchIndex = (code: string) => firstValueFrom(this.http.get<IndexFile>(`assets/search/${code}.json`));
        const [english, translated] = await Promise.all([
            fetchIndex('en'),
            lang === 'en' ? Promise.resolve<IndexFile | null>(null) : fetchIndex(lang).catch(() => null),
        ]);
        const byRoute = new Map(english.pages.map((p) => [p.r, p]));
        for (const page of translated?.pages ?? []) byRoute.set(page.r, page);
        return [...byRoute.values()].map((p) => {
            const foldedTitle = fold(p.t);
            return {
                route: p.r,
                title: p.t,
                foldedTitle,
                titleWords: new Set(wordsOf(foldedTitle)),
                sections: p.s.map(([fragment, heading, text]) => {
                    const foldedHeading = fold(heading);
                    const foldedText = fold(text);
                    return {
                        fragment,
                        heading,
                        text,
                        foldedHeading,
                        foldedText,
                        words: new Set([...wordsOf(foldedHeading), ...wordsOf(foldedText)]),
                        headingWords: new Set(wordsOf(foldedHeading)),
                    };
                }),
            };
        });
    }
}
