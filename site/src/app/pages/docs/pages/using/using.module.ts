import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { SharedModule } from '../../../../shared/shared.module';
import { UsingOverviewComponent } from './overview/overview.component';
import { UsingPluginsComponent } from './plugins/plugins.component';
import { UsingSignInAndSecurityComponent } from './sign-in-and-security/sign-in-and-security.component';
import { UsingAppearanceComponent } from './appearance/appearance.component';
import { UsingDataExplorerComponent } from './data-explorer/data-explorer.component';
import { UsingFilesComponent } from './files/files.component';
import { UsingTerminalAndCommandsComponent } from './terminal-and-commands/terminal-and-commands.component';
import { UsingLogsAndAuditComponent } from './logs-and-audit/logs-and-audit.component';
import { UsingDockerComponent } from './docker/docker.component';
import { UsingMessagingComponent } from './messaging/messaging.component';
import { UsingContentComponent } from './content/content.component';
import { UsingNotificationsComponent } from './notifications/notifications.component';

@NgModule({
    declarations: [UsingOverviewComponent, UsingPluginsComponent, UsingSignInAndSecurityComponent, UsingAppearanceComponent, UsingDataExplorerComponent, UsingFilesComponent, UsingTerminalAndCommandsComponent, UsingLogsAndAuditComponent, UsingDockerComponent, UsingMessagingComponent, UsingContentComponent, UsingNotificationsComponent],
    imports: [
        CommonModule,
        SharedModule,
        RouterModule.forChild([
            { path: '', redirectTo: 'overview', pathMatch: 'full' },
            { path: 'overview', component: UsingOverviewComponent },
            { path: 'plugins', component: UsingPluginsComponent },
            { path: 'sign-in-and-security', component: UsingSignInAndSecurityComponent },
            { path: 'appearance', component: UsingAppearanceComponent },
            { path: 'data-explorer', component: UsingDataExplorerComponent },
            { path: 'files', component: UsingFilesComponent },
            { path: 'terminal-and-commands', component: UsingTerminalAndCommandsComponent },
            { path: 'logs-and-audit', component: UsingLogsAndAuditComponent },
            { path: 'docker', component: UsingDockerComponent },
            { path: 'messaging', component: UsingMessagingComponent },
            { path: 'content', component: UsingContentComponent },
            { path: 'notifications', component: UsingNotificationsComponent },
        ]),
    ],
})
export class UsingModule {}
