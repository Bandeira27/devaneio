import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { SheetRef } from '@shared/ui/sheet/sheet';
import { DvSidebar } from './sidebar';
import { SidebarContent } from './sidebar-content';

/**
 * A barra lateral numa gaveta da esquerda (celular): o mesmo conteúdo da barra do computador, sempre aberta. Escolher um
 * destino fecha a gaveta. Esc e um toque no fundo também fecham (é a folha, `shared/ui/sheet`).
 */
@Component({
  selector: 'dv-sidebar-sheet',
  imports: [DvSidebar],
  templateUrl: './sidebar-sheet.html',
  styleUrl: './sidebar-sheet.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SidebarSheet {
  protected readonly content = inject(SidebarContent);
  protected readonly ref = inject(SheetRef);
}
