import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { SharedModule } from '../../../../shared/shared.module';
import { SiteOverviewComponent } from './overview/overview.component';
import { SiteFirstSiteComponent } from './first-site/first-site.component';
import { SitePagesAndBlocksComponent } from './pages-and-blocks/pages-and-blocks.component';
import { SiteThemesComponent } from './themes/themes.component';
import { SiteFormsComponent } from './forms/forms.component';
import { SiteMenusRedirectsLanguagesComponent } from './menus-redirects-languages/menus-redirects-languages.component';
import { SitePublishingComponent } from './publishing/publishing.component';
import { SiteAddressesComponent } from './addresses/addresses.component';
import { SitePythonAndDotnetComponent } from './python-and-dotnet/python-and-dotnet.component';
import { SiteCommandsAndMcpComponent } from './commands-and-mcp/commands-and-mcp.component';

@NgModule({
    declarations: [SiteOverviewComponent, SiteFirstSiteComponent, SitePagesAndBlocksComponent, SiteThemesComponent, SiteFormsComponent, SiteMenusRedirectsLanguagesComponent, SitePublishingComponent, SiteAddressesComponent, SitePythonAndDotnetComponent, SiteCommandsAndMcpComponent],
    imports: [
        CommonModule,
        SharedModule,
        RouterModule.forChild([
            { path: '', redirectTo: 'overview', pathMatch: 'full' },
            { path: 'overview', component: SiteOverviewComponent },
            { path: 'first-site', component: SiteFirstSiteComponent },
            { path: 'pages-and-blocks', component: SitePagesAndBlocksComponent },
            { path: 'themes', component: SiteThemesComponent },
            { path: 'forms', component: SiteFormsComponent },
            { path: 'menus-redirects-languages', component: SiteMenusRedirectsLanguagesComponent },
            { path: 'publishing', component: SitePublishingComponent },
            { path: 'addresses', component: SiteAddressesComponent },
            { path: 'python-and-dotnet', component: SitePythonAndDotnetComponent },
            { path: 'commands-and-mcp', component: SiteCommandsAndMcpComponent },
        ]),
    ],
})
export class SiteModule {}
