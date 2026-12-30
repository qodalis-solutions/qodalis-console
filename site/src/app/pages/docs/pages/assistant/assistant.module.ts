import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { SharedModule } from '../../../../shared/shared.module';
import { AssistantOverviewComponent } from './overview/overview.component';
import { AssistantApprovalsAndToolsComponent } from './approvals-and-tools/approvals-and-tools.component';

@NgModule({
    declarations: [AssistantOverviewComponent, AssistantApprovalsAndToolsComponent],
    imports: [
        CommonModule,
        SharedModule,
        RouterModule.forChild([
            { path: '', redirectTo: 'overview', pathMatch: 'full' },
            { path: 'overview', component: AssistantOverviewComponent },
            { path: 'approvals-and-tools', component: AssistantApprovalsAndToolsComponent },
        ]),
    ],
})
export class AssistantModule {}
