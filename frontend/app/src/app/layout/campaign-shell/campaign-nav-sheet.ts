import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DvIcon } from '@shared/ui/icon/icon';
import { SHEET_DATA, SheetRef } from '@shared/ui/sheet/sheet';
import { DvSheetHead } from '@shared/ui/sheet/sheet-head';
import type { NavGroup, NavItem } from './campaign-nav';

/** O que a folha do menu recebe: os grupos e o item da página atual. */
export interface CampaignNavSheetData {
  groups: readonly NavGroup[];
  current: NavItem | null;
}

/**
 * O menu da campanha numa folha do pé da tela (celular): os grupos com títulos e os itens em duas colunas, alvos
 * grandes; o último que sobraria sozinho numa linha ocupa as duas. Tocar num item fecha a folha devolvendo o caminho;
 * o item da página atual vem marcado (`aria-current`) e com o foco.
 */
@Component({
  selector: 'dv-campaign-nav-sheet',
  imports: [DvIcon, DvSheetHead],
  templateUrl: './campaign-nav-sheet.html',
  styleUrl: './campaign-nav-sheet.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CampaignNavSheet {
  protected readonly data = inject(SHEET_DATA) as CampaignNavSheetData;
  protected readonly ref = inject<SheetRef<string[]>>(SheetRef);
}
