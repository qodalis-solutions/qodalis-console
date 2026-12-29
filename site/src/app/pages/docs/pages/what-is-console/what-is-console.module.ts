import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { WhatIsConsoleComponent } from './what-is-console.component';
import { SharedModule } from '../../../../shared/shared.module';

@NgModule({
    declarations: [WhatIsConsoleComponent],
    imports: [
        CommonModule,
        SharedModule,
        RouterModule.forChild([
            { path: '', component: WhatIsConsoleComponent },
        ]),
    ],
})
export class WhatIsConsoleModule {}
