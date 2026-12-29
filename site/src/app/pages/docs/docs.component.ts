import { Component, DestroyRef, HostListener, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Title } from '@angular/platform-browser';
import { NavigationEnd, Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { filter, merge } from 'rxjs';
import { DOCS_NAV, NavItem } from '../../data/navigation';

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

@Component({
    standalone: false,
    selector: 'docs-shell',
    templateUrl: './docs.component.html',
    styleUrls: ['./docs.component.sass'],
})
export class DocsComponent {
    sidebarOpen = false;
    /** The pages before and after the current one, for the links below it. */
    pager: { prev?: NavItem; next?: NavItem } = {};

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
    }

    @HostListener('document:keydown.escape')
    closeSidebar(): void {
        this.sidebarOpen = false;
    }

    private update(): void {
        this.updateTitle();
        const path = this.router.url.split(/[?#]/)[0];
        const index = PAGES.findIndex((p) => p.path === path);
        this.pager = index < 0 ? {} : { prev: PAGES[index - 1], next: PAGES[index + 1] };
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
