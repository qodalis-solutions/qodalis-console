import { Component, HostListener, inject } from '@angular/core';
import { ThemeService, ThemeMode } from './services/theme.service';
import { TranslateService } from '@ngx-translate/core';
import { SearchService } from './services/search.service';
import { LANGUAGES, Language, DEFAULT_LANG, LANG_STORAGE_KEY } from './data/languages';

@Component({
    standalone: false,
    selector: 'app-root',
    templateUrl: './app.component.html',
    styleUrls: ['./app.component.sass'],
})
export class AppComponent {
    title = 'Qodalis Console';

    readonly theme = inject(ThemeService);
    readonly search = inject(SearchService);

    languages = LANGUAGES;
    currentLang: Language;
    langDropdownOpen = false;

    constructor(private translate: TranslateService) {
        const browserLangPrefix = navigator.language?.split('-')[0];
        const supportedCodes = LANGUAGES.map((l) => l.code);
        const storedLang = localStorage.getItem(LANG_STORAGE_KEY);

        let langCode: string;
        if (storedLang && supportedCodes.includes(storedLang)) {
            langCode = storedLang;
        } else if (supportedCodes.includes(browserLangPrefix)) {
            langCode = browserLangPrefix;
        } else {
            langCode = DEFAULT_LANG;
        }

        this.translate.use(langCode);
        // Screen readers and the browser's hyphenation and quotes follow the language of the page
        document.documentElement.lang = langCode;
        this.translate.onLangChange.subscribe((e) => (document.documentElement.lang = e.lang));
        this.currentLang = LANGUAGES.find((l) => l.code === langCode) || LANGUAGES[0];
    }

    switchLang(lang: Language): void {
        this.translate.use(lang.code);
        this.currentLang = lang;
        localStorage.setItem(LANG_STORAGE_KEY, lang.code);
        this.langDropdownOpen = false;
    }

    toggleLangDropdown(): void {
        this.langDropdownOpen = !this.langDropdownOpen;
    }

    /** Label key of the theme button: names the current mode. */
    themeLabel(mode: ThemeMode): string {
        return `nav.theme.${mode}`;
    }

    @HostListener('document:click')
    @HostListener('document:keydown.escape')
    closeLangDropdown(): void {
        this.langDropdownOpen = false;
    }
}
