import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  effect,
  inject,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { whenOf } from '@shared/game/when';
import { DvBadge } from '@shared/ui/badge/badge';
import { DvButton } from '@shared/ui/button/button';
import { DvDisclosure } from '@shared/ui/disclosure/disclosure';
import { DvEmblem } from '@shared/ui/emblem/emblem';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { focusElement } from '@shared/ui/focus';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvOrnament } from '@shared/ui/ornament/ornament';
import { DvState } from '@shared/ui/state/state';
import { DraftList } from '../../components/draft-list/draft-list';
import { HomeStore } from '../../home.store';
import { DvTooltip } from '@shared/ui/tooltip/tooltip';

/**
 * Tela inicial: as campanhas do servidor em cards (emblema, título, premissa e quantas mesas há neste aparelho). Tocar
 * num card abre a campanha. Quem já tem mesa guardada vê "Continuar de onde parou" no alto; quem recebeu um convite
 * cola o link no fim. Com o editor ligado, os rascunhos vêm antes dos cards, e o último card é "Nova campanha".
 */
@Component({
  selector: 'dv-home-page',
  imports: [
    DvTooltip,
    RouterLink,
    DvBadge,
    DvButton,
    DvDisclosure,
    DvEmblem,
    DvField,
    DvIcon,
    DvInput,
    DvOrnament,
    DvState,
    DraftList,
  ],
  providers: [HomeStore],
  templateUrl: './home-page.html',
  styleUrl: './home-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomePage implements OnInit {
  protected readonly fieldValue = fieldValue;
  protected readonly store = inject(HomeStore);
  private readonly fragment = toSignal(inject(ActivatedRoute).fragment);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  protected readonly when = (time: number): string => whenOf(time, Date.now());

  constructor() {
    // "Rascunhos", na barra lateral, leva a esta página já no título da lista, quando ela existir.
    effect(() => {
      if (this.fragment() === 'rascunhos' && this.store.state() === 'ready') {
        afterNextRender(() => this.showDrafts(), { injector: this.injector });
      }
    });
  }

  private showDrafts(): void {
    const title = this.host.nativeElement.querySelector<HTMLElement>('#rascunhos-titulo');
    if (title) {
      focusElement(title);
      title.scrollIntoView({ block: 'center' });
    }
  }

  ngOnInit(): void {
    void this.store.load();
  }
}
