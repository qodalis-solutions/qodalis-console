import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { UpgradingComponent } from './upgrading.component';
import { SharedModule } from '../../../../shared/shared.module';

@NgModule({
    declarations: [UpgradingComponent],
    imports: [
        CommonModule,
        SharedModule,
        RouterModule.forChild([{ path: '', component: UpgradingComponent }]),
    ],
})
export class UpgradingModule {}
