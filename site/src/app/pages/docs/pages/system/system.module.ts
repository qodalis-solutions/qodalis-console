import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { SharedModule } from '../../../../shared/shared.module';
import { SystemHealthComponent } from './health/health.component';
import { SystemOverviewComponent } from './overview/overview.component';

@NgModule({
    declarations: [SystemHealthComponent, SystemOverviewComponent],
    imports: [
        CommonModule,
        SharedModule,
        RouterModule.forChild([
            { path: '', redirectTo: 'overview', pathMatch: 'full' },
            { path: 'overview', component: SystemOverviewComponent },
            { path: 'health', component: SystemHealthComponent },
        ]),
    ],
})
export class SystemModule {}
