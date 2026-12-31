import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { SharedModule } from '../../../../shared/shared.module';
import { AssistantOverviewComponent } from './overview/overview.component';
import { AssistantSettingUpComponent } from './setting-up/setting-up.component';
import { AssistantUsingComponent } from './using/using.component';
import { AssistantTerminalComponent } from './terminal/terminal.component';
import { AssistantApprovalsAndToolsComponent } from './approvals-and-tools/approvals-and-tools.component';

@NgModule({
    declarations: [
        AssistantOverviewComponent,
        AssistantSettingUpComponent,
        AssistantUsingComponent,
        AssistantTerminalComponent,
        AssistantApprovalsAndToolsComponent,
    ],
    imports: [
        CommonModule,
        SharedModule,
        RouterModule.forChild([
            { path: '', redirectTo: 'overview', pathMatch: 'full' },
            { path: 'overview', component: AssistantOverviewComponent },
            { path: 'setting-up', component: AssistantSettingUpComponent },
            { path: 'using', component: AssistantUsingComponent },
            { path: 'terminal', component: AssistantTerminalComponent },
            { path: 'approvals-and-tools', component: AssistantApprovalsAndToolsComponent },
        ]),
    ],
})
export class AssistantModule {}
