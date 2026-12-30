import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule, Routes } from '@angular/router';
import { DocsComponent } from './docs.component';
import { SidebarComponent } from './components/sidebar/sidebar.component';
import { NotFoundComponent } from './components/not-found/not-found.component';
import { SharedModule } from '../../shared/shared.module';

const routes: Routes = [
    {
        path: '',
        component: DocsComponent,
        children: [
            {
                path: '',
                redirectTo: 'what-is-qodalis-console',
                pathMatch: 'full',
            },
            {
                path: 'what-is-qodalis-console',
                loadChildren: () =>
                    import('./pages/what-is-console/what-is-console.module').then(
                        (m) => m.WhatIsConsoleModule,
                    ),
            },
            {
                path: 'getting-started',
                loadChildren: () =>
                    import('./pages/getting-started/getting-started.module').then(
                        (m) => m.GettingStartedModule,
                    ),
            },
            {
                path: 'architecture',
                loadChildren: () =>
                    import('./pages/architecture/architecture.module').then(
                        (m) => m.ArchitectureModule,
                    ),
            },
            {
                path: 'console',
                loadChildren: () =>
                    import('./pages/console/console.module').then(
                        (m) => m.ConsoleModule,
                    ),
            },
            {
                path: 'upgrading',
                loadChildren: () =>
                    import('./pages/upgrading/upgrading.module').then(
                        (m) => m.UpgradingModule,
                    ),
            },
            {
                path: 'using',
                loadChildren: () =>
                    import('./pages/using/using.module').then(
                        (m) => m.UsingModule,
                    ),
            },
            {
                path: 'site',
                loadChildren: () =>
                    import('./pages/site/site.module').then(
                        (m) => m.SiteModule,
                    ),
            },
            {
                path: 'extensions',
                loadChildren: () =>
                    import('./pages/extensions/extensions.module').then(
                        (m) => m.ExtensionsModule,
                    ),
            },
            {
                path: 'system',
                loadChildren: () =>
                    import('./pages/system/system.module').then(
                        (m) => m.SystemModule,
                    ),
            },
            {
                path: 'connections',
                loadChildren: () =>
                    import('./pages/connections/connections.module').then(
                        (m) => m.ConnectionsModule,
                    ),
            },
            {
                path: 'assistant',
                loadChildren: () =>
                    import('./pages/assistant/assistant.module').then(
                        (m) => m.AssistantModule,
                    ),
            },
            {
                path: 'secrets',
                loadChildren: () =>
                    import('./pages/secrets/secrets.module').then(
                        (m) => m.SecretsModule,
                    ),
            },
            {
                path: 'reports',
                loadChildren: () =>
                    import('./pages/reports/reports.module').then(
                        (m) => m.ReportsModule,
                    ),
            },
            {
                path: 'flows',
                loadChildren: () =>
                    import('./pages/flows/flows.module').then(
                        (m) => m.FlowsModule,
                    ),
            },
            {
                path: 'tasks',
                loadChildren: () =>
                    import('./pages/tasks/tasks.module').then(
                        (m) => m.TasksModule,
                    ),
            },
            {
                path: 'jobs',
                loadChildren: () =>
                    import('./pages/jobs/jobs.module').then(
                        (m) => m.JobsModule,
                    ),
            },
            {
                path: 'events',
                loadChildren: () =>
                    import('./pages/events/events.module').then(
                        (m) => m.EventsModule,
                    ),
            },
            {
                path: 'cache',
                loadChildren: () =>
                    import('./pages/cache/cache.module').then(
                        (m) => m.CacheModule,
                    ),
            },
            {
                path: '**',
                component: NotFoundComponent,
            },
        ],
    },
];

@NgModule({
    declarations: [DocsComponent, SidebarComponent, NotFoundComponent],
    imports: [CommonModule, SharedModule, RouterModule.forChild(routes)],
})
export class DocsModule {}
