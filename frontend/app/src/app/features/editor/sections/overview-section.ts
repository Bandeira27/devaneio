import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { EditorStore } from '../editor.store';
import { CampaignForm } from '../items/campaign-form';

/** A visão geral da campanha: a ficha dela, no cartão da seção. */
@Component({
  selector: 'dv-overview-section',
  imports: [CampaignForm],
  templateUrl: './overview-section.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OverviewSection {
  protected readonly store = inject(EditorStore);
}
