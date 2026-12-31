import {
    AfterViewInit,
    ChangeDetectorRef,
    Component,
    ComponentRef,
    DestroyRef,
    ElementRef,
    HostListener,
    ViewChild,
    ViewContainerRef,
    inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Title } from '@angular/platform-browser';
import { NavigationEnd, Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { filter, merge } from 'rxjs';
import { DOCS_NAV, NavItem } from '../../data/navigation';
import { SearchService } from '../../services/search.service';
import { PAGE_TRANSLATIONS } from './page-translations.generated';

/** One entry of the "On this page" list. */
export interface TocEntry {
    id: string;
    text: string;
    /** 2 for an h2, 3 for an h3 (shown nested). */
    level: number;
}

/** A list needs at least this many headings to be worth showing. */
const MIN_TOC_ENTRIES = 3;

const SITE_NAME = 'Qodalis Console';

/** Sidebar label keys of a docs path (and of its section, when it is in one), from the navigation tree. */
function navLabels(
    path: string,
    items: NavItem[] = DOCS_NAV,
    parent?: NavItem,
): { label: string; section?: string } | undefined {
    for (const item of items) {
        if (item.path === path) return { label: item.label, section: parent?.label };
        const child = item.children && navLabels(path, item.children, item);
        if (child) return child;
    }
    return undefined;
}

/** Every page of the docs in sidebar order (group headers have none). */
function flattenNav(items: NavItem[] = DOCS_NAV): NavItem[] {
    return items.flatMap((item) => [
        ...(item.group || item.external ? [] : [item]),
        ...flattenNav(item.children ?? []),
    ]);
}

const PAGES = flattenNav();

/** Offset below the fixed nav that anchor jumps keep (see scrollOffset in the routing module). */
const ANCHOR_OFFSET = 72;

@Component({
    standalone: false,
    selector: 'docs-shell',
    templateUrl: './docs.component.html',
    styleUrls: ['./docs.component.sass'],
})
export class DocsComponent implements AfterViewInit {
    sidebarOpen = false;
    /** The pages before and after the current one, for the links below it. */
    pager: { prev?: NavItem; next?: NavItem; prevGroup?: string; nextGroup?: string } = {};
    /** The reader reads another language than English and this page has no translated body. */
    untranslated = false;
    /** The h2 and h3 of the body on screen, and the one the reader is at. */
    headings: TocEntry[] = [];
    activeId = '';
    readonly minTocEntries = MIN_TOC_ENTRIES;

    @ViewChild('translatedAnchor', { read: ViewContainerRef }) private translatedAnchor!: ViewContainerRef;

    /** The English body the router outlet activated, and the translated one shown instead of it. */
    private english?: HTMLElement;
    private translatedRef?: ComponentRef<unknown>;
    private bodyToken = 0;
    private headingsObserver?: IntersectionObserver;
    private scanTimer?: ReturnType<typeof setTimeout>;

    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly destroyRef = inject(DestroyRef);
    private readonly cdr = inject(ChangeDetectorRef);
    private readonly search = inject(SearchService);
    private readonly router = inject(Router);
    private readonly title = inject(Title);
    private readonly translate = inject(TranslateService);

    constructor() {
        // Each page's <title> is written into its static HTML, which only a
        // full load reads: keep it in step when navigating inside the app
        merge(
            this.router.events.pipe(filter((e) => e instanceof NavigationEnd)),
            this.translate.onLangChange,
        )
            .pipe(takeUntilDestroyed(inject(DestroyRef)))
            .subscribe(() => this.update());
        this.update();
        this.translate.onLangChange.pipe(takeUntilDestroyed(inject(DestroyRef))).subscribe(() => this.showBody());
    }

    ngAfterViewInit(): void {
        // The body changes under the shell (lazy page, translated body, language, titles that load): build the list
        // of headings from whatever is rendered, a moment after the DOM settles
        const main = this.host.nativeElement.querySelector('main');
        const mutations = new MutationObserver(() => this.scheduleScan());
        if (main) mutations.observe(main, { childList: true, subtree: true, characterData: true });
        this.destroyRef.onDestroy(() => {
            this.clearTranslated();
            mutations.disconnect();
            this.headingsObserver?.disconnect();
            clearTimeout(this.scanTimer);
        });
        this.scheduleScan();
    }

    openSearch(): void {
        this.sidebarOpen = false;
        this.search.open();
    }

    onTocClick(entry: TocEntry, details?: HTMLDetailsElement): void {
        this.activeId = entry.id;
        if (details) details.open = false;
    }

    private scheduleScan(): void {
        clearTimeout(this.scanTimer);
        this.scanTimer = setTimeout(() => this.scanHeadings(), 60);
    }

    private scanHeadings(): void {
        const elements = Array.from(this.bodyElement()?.querySelectorAll<HTMLElement>('h2[id], h3[id]') ?? []);
        const entries = elements.map((el) => ({
            id: el.id,
            text: (el.textContent ?? '').replace(/\s+/g, ' ').trim(),
            level: el.tagName === 'H3' ? 3 : 2,
        }));
        const same =
            entries.length === this.headings.length &&
            entries.every((e, i) => e.id === this.headings[i].id && e.text === this.headings[i].text);
        if (same) return;
        this.headings = entries;
        this.headingsObserver?.disconnect();
        this.headingsObserver = undefined;
        if (entries.length < MIN_TOC_ENTRIES) {
            this.activeId = '';
            this.cdr.detectChanges();
            return;
        }
        // The observer only says "a heading crossed the band below the nav": which section the reader is in is
        // worked out from the positions, the last heading above the band's top.
        const update = () => {
            const line = ANCHOR_OFFSET + 24;
            let current = elements[0];
            for (const el of elements) {
                if (el.getBoundingClientRect().top <= line) current = el;
            }
            if (this.activeId === current.id) return;
            this.activeId = current.id;
            // Observer callbacks may run outside Angular's zone
            this.cdr.detectChanges();
        };
        this.headingsObserver = new IntersectionObserver(update, { rootMargin: `-${ANCHOR_OFFSET}px 0px -70% 0px` });
        elements.forEach((el) => this.headingsObserver!.observe(el));
        update();
        this.cdr.detectChanges();
    }

    /** The router outlet activated a page: its English body is in the DOM now. */
    onActivate(): void {
        // The outlet puts the page's component after itself, before its container marker (a comment). The page that
        // was left can still be there (it is removed after its leave animation): the new one is the last element.
        let node = this.host.nativeElement.querySelector('main > router-outlet')?.nextSibling ?? null;
        let host: HTMLElement | undefined;
        while (node && node.nodeType !== Node.COMMENT_NODE) {
            if (node.nodeType === Node.ELEMENT_NODE) host = node as HTMLElement;
            node = node.nextSibling;
        }
        this.english = host;
        this.showBody();
    }

    onDeactivate(): void {
        this.english = undefined;
        this.clearTranslated();
        this.untranslated = false;
    }

    /** The element holding the body the reader sees: the translated one, else the English one. */
    bodyElement(): HTMLElement | undefined {
        return this.translatedRef?.location.nativeElement ?? this.english;
    }

    /**
     * Shows the page in the reader's language: its translated body when there is one (instead of the English one, as a
     * whole page), else the English body, with a note above it when the reader's language is not English.
     */
    private async showBody(): Promise<void> {
        const token = ++this.bodyToken;
        const english = this.english;
        if (!english) return;
        const lang = this.translate.getCurrentLang() ?? 'en';
        const load = PAGE_TRANSLATIONS[english.tagName.toLowerCase()]?.[lang];
        if (!load) {
            this.clearTranslated();
            this.setEnglishVisible(english, true);
            this.untranslated = lang !== 'en' && PAGES.some((p) => p.path === this.router.url.split(/[?#]/)[0]);
            return;
        }
        // Hidden at once, so the English body never flashes before the translated one
        this.setEnglishVisible(english, false);
        this.untranslated = false;
        let type;
        try {
            type = await load();
        } catch {
            if (token === this.bodyToken) this.setEnglishVisible(english, true);
            return;
        }
        if (token !== this.bodyToken || english !== this.english) return;
        this.clearTranslated();
        this.translatedRef = this.translatedAnchor.createComponent(type);
        this.translatedRef.changeDetectorRef.detectChanges();
        this.scrollToFragment();
    }

    private clearTranslated(): void {
        this.translatedRef?.destroy();
        this.translatedRef = undefined;
    }

    /**
     * Hides or shows the English body. While hidden its ids are parked in data-id, so that a link to `#section`
     * finds the heading of the translated body (the same id) and not the hidden one.
     */
    private setEnglishVisible(english: HTMLElement, visible: boolean): void {
        english.hidden = !visible;
        english.style.display = visible ? '' : 'none';
        if (visible) {
            english.querySelectorAll('[data-parked-id]').forEach((el) => {
                el.id = el.getAttribute('data-parked-id') ?? '';
                el.removeAttribute('data-parked-id');
            });
        } else {
            english.querySelectorAll('[id]').forEach((el) => {
                el.setAttribute('data-parked-id', el.id);
                el.removeAttribute('id');
            });
        }
    }

    /** The router scrolls to a fragment before the translated body exists: do it again once it does. */
    private scrollToFragment(): void {
        const fragment = this.router.url.split('#')[1];
        if (!fragment) return;
        const id = decodeURIComponent(fragment);
        setTimeout(() => {
            const el = this.bodyElement()?.querySelector(`[id="${CSS.escape(id)}"]`) as HTMLElement | null;
            if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - ANCHOR_OFFSET, behavior: 'auto' });
        });
    }

    @HostListener('document:keydown.escape')
    closeSidebar(): void {
        this.sidebarOpen = false;
    }

    private update(): void {
        this.updateTitle();
        const path = this.router.url.split(/[?#]/)[0];
        const index = PAGES.findIndex((p) => p.path === path);
        if (index < 0) {
            this.pager = {};
            return;
        }
        // A neighbour in another sidebar group is named with its group ("Tasks · Overview")
        const here = navLabels(path)?.section;
        const groupOf = (item?: NavItem) => {
            const section = item && navLabels(item.path)?.section;
            return section && section !== here ? section : undefined;
        };
        this.pager = {
            prev: PAGES[index - 1],
            next: PAGES[index + 1],
            prevGroup: groupOf(PAGES[index - 1]),
            nextGroup: groupOf(PAGES[index + 1]),
        };
    }

    private updateTitle(): void {
        const path = this.router.url.split(/[?#]/)[0];
        const labels = navLabels(path);
        if (!labels) return;
        // Before the translations load, instant() returns the key itself
        const page = this.translate.instant(labels.label);
        const section = labels.section && this.translate.instant(labels.section);
        if (page === labels.label || (labels.section && section === labels.section)) return;
        // "Overview" alone says nothing: a page in a section is named after it
        this.title.setTitle(`${section ? `${section}: ${page}` : page} — ${SITE_NAME}`);
    }
}
