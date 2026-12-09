import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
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

  protected readonly kind = computed<OutcomeKind | null>(() => {
    const status = this.store.status();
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
