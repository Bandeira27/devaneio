import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { clockText } from '@shared/game/play-time';
import { DvButton } from '@shared/ui/button/button';
import { TableStore } from '../../table.store';

/** Como a partida terminou: a história chegou ao fim (vitória ou derrota) ou o anfitrião a encerrou. */
export type OutcomeKind = 'won' | 'lost' | 'ended';

const COPY: Record<OutcomeKind, { title: string; lead: string }> = {
  won: {
    title: 'Vitória!',
    lead: 'Os marcos da campanha foram concluídos: a história chegou ao fim.',
  },
  lost: {
    title: 'Derrota.',
    lead: 'Todos os personagens caíram: a história termina aqui.',
  },
  ended: {
    title: 'Partida encerrada.',
    lead: 'O anfitrião encerrou a partida. A história continua aqui para ler.',
  },
};

/**
 * O desfecho da partida no lugar do aviso seco: o resultado, um resumo curto do que o grupo fez (turnos, marcos e tempo de
 * jogo) e os próximos passos. Vitória e derrota mandam sobre "encerrada". Só o anfitrião vê "Jogar de novo", que leva ao
 * caminho de criar uma mesa nova da mesma campanha. Não aparece enquanto a partida está em andamento.
 *
 * O cartão mora no alto da mesa e o feed rola até o fim da história enquanto ela é contada, então ele ficaria fora da
 * vista: quando o desfecho existe e o texto terminou de aparecer, a tela volta a ele, uma vez (suave, e direta com
 * movimento reduzido). Numa mesa que já abre terminada o feed nem rola (`openAtTop`): o cartão já está à vista.
 */
@Component({
  selector: 'dv-outcome-card',
  imports: [RouterLink, DvButton],
  templateUrl: './outcome-card.html',
  styleUrl: './outcome-card.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OutcomeCard {
  protected readonly store = inject(TableStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private shown = false;

  constructor() {
    effect(() => {
      if (this.copy() === null || !this.store.storyIdle() || this.shown) {
        return;
      }
      this.shown = true;
      afterNextRender(
        () => {
          const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
          this.host.nativeElement
            .querySelector('section')
            ?.scrollIntoView?.({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
        },
        { injector: this.injector },
      );
    });
  }

  protected readonly kind = computed<OutcomeKind | null>(() => {
    const status = this.store.status();
    if (status === 'lost' && this.store.defeatHeld()) {
      return null; // a caveira do grupo vem antes do cartão
    }
    if (status === 'won' || status === 'lost') {
      return status;
    }
    return this.store.phase() === 'ended' ? 'ended' : null;
  });
  protected readonly copy = computed(() => {
    const kind = this.kind();
    return kind === null ? null : COPY[kind];
  });
  protected readonly beats = computed(() => {
    const states = Object.values(this.store.table()?.state.beats ?? {});
    return { done: states.filter((s) => s === 'done').length, total: states.length };
  });
  protected readonly time = computed(() => clockText(this.store.playClock().seconds));
  protected readonly bookLink = computed(() => ['/mesa', this.store.tableId(), 'livro']);
  protected readonly again = computed(() => {
    const campaignId = this.store.table()?.campaign.id;
    return campaignId ? ['/c', campaignId, 'nova-mesa'] : null;
  });
}
