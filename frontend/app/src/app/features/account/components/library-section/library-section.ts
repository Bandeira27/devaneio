import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  inject,
} from '@angular/core';
import type { LibraryCharacterView } from '@contract/api_responses';
import { DvButton } from '@shared/ui/button/button';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvNotice } from '@shared/ui/notice/notice';
import { DvRecord } from '@shared/ui/record/record';
import { DvState } from '@shared/ui/state/state';
import { Sheet } from '@shared/ui/sheet/sheet';
import { LibraryEditSheet, type LibraryEditData } from './library-edit-sheet';
import { LibraryStore, VISIBLE_CHARACTERS } from './library.store';

/**
 * "Meus personagens" em `/conta`: as cópias guardadas, com editar (nome e inventário) e apagar. Guardar um personagem
 * na biblioteca se faz na ficha da mesa. Estados: carregando, erro com "tentar de novo", vazio explicado, lista com teto
 * e "ver todos". Depois de apagar, o foco volta ao título da seção.
 */
@Component({
  selector: 'dv-library-section',
  imports: [DvButton, DvIcon, DvNotice, DvRecord, DvState],
  providers: [LibraryStore],
  templateUrl: './library-section.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LibrarySection implements OnInit {
  protected readonly store = inject(LibraryStore);
  private readonly sheet = inject(Sheet);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  ngOnInit(): void {
    void this.store.load();
  }

  protected async edit(character: LibraryCharacterView): Promise<void> {
    const data: LibraryEditData = {
      character,
      save: (name, inventory) => this.store.save(character, name, inventory),
    };
    await this.sheet.open<boolean>(LibraryEditSheet, { label: `Editar ${character.name}`, data });
    await this.store.load(true); // a cópia pode ter sumido (outro aparelho); o foco volta sozinho ao botão
  }

  protected async remove(character: LibraryCharacterView): Promise<void> {
    if (await this.store.remove(character)) {
      this.focusTitle(); // a linha saiu: o botão que tinha o foco não existe mais
    }
  }

  /** O foco vai ao primeiro personagem revelado (o botão "ver todos" sumiu), e não ao título. */
  protected showAll(): void {
    this.store.showAll.set(true);
    afterNextRender(
      () => {
        const rows = this.host.nativeElement.querySelectorAll('dv-record');
        rows[VISIBLE_CHARACTERS]?.querySelector<HTMLElement>('button')?.focus();
      },
      { injector: this.injector },
    );
  }

  private focusTitle(): void {
    this.host.nativeElement.querySelector<HTMLElement>('#titulo-biblioteca')?.focus();
  }
}
