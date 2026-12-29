import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { ExtensionsComponent } from './extensions.component';
import { SharedModule } from '../../../../shared/shared.module';

@NgModule({
    declarations: [ExtensionsComponent],
    imports: [
        CommonModule,
        SharedModule,
        RouterModule.forChild([
            { path: '', component: ExtensionsComponent },
        ]),
    ],
})
export class ExtensionsModule {}
