import { ChangeDetectorRef, Component, ElementRef, HostListener, ViewChild, effect, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { SearchGroup, SearchHit, SearchService } from '../services/search.service';

/** The search dialog: a combobox over the docs index. Opened from the nav, the drawer, `/` and Ctrl/Cmd+K. */
@Component({
    standalone: false,
    selector: 'app-search',
    templateUrl: './search.component.html',
})
export class SearchComponent {
    readonly search = inject(SearchService);

    query = '';
    groups: SearchGroup[] = [];
    /** The results in the order they are shown, for the arrow keys. */
    flat: SearchHit[] = [];
    active = 0;
    loading = false;
    failed = false;

    @ViewChild('input') private input?: ElementRef<HTMLInputElement>;
    @ViewChild('list') private list?: ElementRef<HTMLElement>;

    private readonly router = inject(Router);
    private readonly translate = inject(TranslateService);
    private readonly cdr = inject(ChangeDetectorRef);
    private returnFocus: HTMLElement | null = null;
    private run = 0;

    constructor() {
        effect(() => {
            const open = this.search.isOpen();
            document.documentElement.style.overflow = open ? 'hidden' : '';
            if (open) {
                this.returnFocus = document.activeElement as HTMLElement | null;
                this.query = '';
                this.groups = [];
                this.flat = [];
                this.failed = false;
                this.active = 0;
                // The dialog is rendered by the time this runs
                setTimeout(() => {
                    this.input?.nativeElement.focus();
                    this.warmUp();
                });
            } else {
                this.returnFocus?.focus?.();
                this.returnFocus = null;
            }
        });
    }

    get hasQuery(): boolean {
        return this.query.trim().length > 0;
    }

    optionId(index: number): string {
        return `search-option-${index}`;
    }

    /** Index of a hit in the flat list of results. */
    indexOf(group: SearchGroup, hit: SearchHit): number {
        return this.flat.indexOf(hit);
    }

    onInput(event: Event): void {
        this.query = (event.target as HTMLInputElement).value;
        void this.runSearch();
    }

    onKeydown(event: KeyboardEvent): void {
        switch (event.key) {
            case 'Escape':
                event.preventDefault();
                this.search.close();
                break;
            case 'ArrowDown':
            case 'ArrowUp': {
                if (!this.flat.length) return;
                event.preventDefault();
                const step = event.key === 'ArrowDown' ? 1 : -1;
                this.active = (this.active + step + this.flat.length) % this.flat.length;
                setTimeout(() => this.list?.nativeElement.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }));
                break;
            }
            case 'Enter':
                if (this.flat[this.active]) {
                    event.preventDefault();
                    this.go(this.flat[this.active]);
                }
                break;
            case 'Tab':
                // The dialog has one stop: the field
                event.preventDefault();
                break;
        }
    }

    go(hit: SearchHit): void {
        this.search.close();
        const [path, current] = this.router.url.split('#');
        if (path === hit.route && (current ?? '') === hit.fragment) {
            // The router ignores a link to where it already is: scroll there
            this.scrollTo(hit.fragment);
            return;
        }
        void this.router.navigate([hit.route], { fragment: hit.fragment || undefined });
    }

    private scrollTo(fragment: string): void {
        if (!fragment) {
            window.scrollTo({ top: 0 });
            return;
        }
        document.getElementById(fragment)?.scrollIntoView();
    }

    /** Starts fetching the index when the dialog opens, so the first letters already find something. */
    private warmUp(): void {
        this.loading = true;
        this.search.pages(this.lang()).then(
            () => {
                this.loading = false;
                this.cdr.detectChanges();
                if (this.hasQuery) void this.runSearch();
            },
            () => {
                this.loading = false;
                this.failed = true;
                this.cdr.detectChanges();
            },
        );
    }

    private lang(): string {
        return this.translate.getCurrentLang() ?? 'en';
    }

    private async runSearch(): Promise<void> {
        const run = ++this.run;
        if (!this.hasQuery) {
            this.groups = [];
            this.flat = [];
            return;
        }
        try {
            const pages = await this.search.pages(this.lang());
            if (run !== this.run) return;
            this.failed = false;
            this.groups = this.search.search(pages, this.query);
            this.flat = this.groups.flatMap((g) => g.hits);
            this.active = 0;
        } catch {
            if (run !== this.run) return;
            this.failed = true;
            this.groups = [];
            this.flat = [];
        }
        this.cdr.detectChanges();
    }

    @HostListener('document:keydown', ['$event'])
    onGlobalKey(event: KeyboardEvent): void {
        if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
            event.preventDefault();
            this.search.isOpen() ? this.search.close() : this.search.open();
            return;
        }
        if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !this.search.isOpen()) {
            const target = event.target as HTMLElement | null;
            const typing = target && (/^(input|textarea|select)$/i.test(target.tagName) || target.isContentEditable);
            if (typing) return;
            event.preventDefault();
            this.search.open();
        }
    }
}
