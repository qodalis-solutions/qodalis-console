import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { SharedModule } from '../../../../shared/shared.module';
import { JobsRuntimeComponent } from './runtime/runtime.component';
import { JobsConsoleComponent } from './console/console.component';

@NgModule({
    declarations: [JobsRuntimeComponent, JobsConsoleComponent],
    imports: [
        CommonModule,
        SharedModule,
        RouterModule.forChild([
            { path: '', redirectTo: 'console', pathMatch: 'full' },
            { path: 'console', component: JobsConsoleComponent },
            { path: 'runtime', component: JobsRuntimeComponent },
        ]),
    ],
})
export class JobsModule {}
