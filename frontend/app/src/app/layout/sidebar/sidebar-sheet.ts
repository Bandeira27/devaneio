import { ChangeDetectionStrategy, Component, effect, inject } from '@angular/core';
import { DvButton } from '@shared/ui/button/button';
import { DvIcon } from '@shared/ui/icon/icon';
import { SheetRef } from '@shared/ui/sheet/sheet';
import { DvTooltip } from '@shared/ui/tooltip/tooltip';
import { DvSidebar } from './sidebar';
import { SidebarContent } from './sidebar-content';
import { SidebarState } from './sidebar-state';

/**
 * A barra lateral numa gaveta da esquerda (celular): o mesmo conteúdo da barra do computador, sempre aberta. Escolher um
 * destino, o botão de fechar no canto, `Esc` e um toque no fundo fecham a gaveta (é a folha, `shared/ui/sheet`). Ela
 * também se fecha sozinha quando o estado da barra diz que não está mais aberta (o atalho `Ctrl+B`) ou quando a janela
 * cresce a ponto de a barra ficar fixa ao lado da página.
 */
@Component({
  selector: 'dv-sidebar-sheet',
  imports: [DvButton, DvIcon, DvSidebar, DvTooltip],
  templateUrl: './sidebar-sheet.html',
  styleUrl: './sidebar-sheet.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SidebarSheet {
  protected readonly content = inject(SidebarContent);
  protected readonly ref = inject(SheetRef);
  private readonly state = inject(SidebarState);

  constructor() {
    effect(() => {
      if (!this.state.mobileOpen() || this.state.docked()) {
        this.ref.close();
      }
    });
  }
}
