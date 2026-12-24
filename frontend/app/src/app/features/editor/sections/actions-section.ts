import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Action } from '@contract/api_responses';
import { DvButton } from '@shared/ui/button/button';
import { DvState } from '@shared/ui/state/state';
import { DvIcon } from '@shared/ui/icon/icon';
import { EditorDesk } from '../editor-desk';
import { focusTitle } from '../focus-title';
import { EditorStore } from '../editor.store';
import { UNNAMED } from '../components/rule-vocabulary';

/**
 * As ações próprias da campanha, numa lista: nome, quem as usa e a frase que o servidor disse na última conferência.
 * "Editar" abre a ação; "Nova ação" cria uma e a abre. As do sistema só aparecem numa frase.
 */
@Component({
  selector: 'dv-actions-section',
  imports: [DvState, DvButton, DvIcon, RouterLink],
  templateUrl: './actions-section.html',
  styleUrl: './rules-section.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ActionsSection {
  protected readonly store = inject(EditorStore);
  protected readonly desk = inject(EditorDesk);
  protected readonly unnamed = UNNAMED;
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');

  constructor() {
    focusTitle('action', this.heading);
  }

  /** As ações do sistema, numa frase (elas valem para qualquer campanha dele e se mudam no sistema de regras). */
  protected readonly fromSystem = computed(() => {
    const rules = this.store.rules();
    const known = this.store.knownActions();
    if (rules === null || known === null) {
      return ''; // ainda não se sabe: melhor não dizer nada que dizer "não tem"
    }
    const count = known.filter((a) => a.origin === 'system').length;
    return count === 0
      ? `O sistema ${rules.name} não tem ações: as daqui valem só nesta campanha.`
      : `O sistema ${rules.name} tem ${count} ação${count === 1 ? '' : 'ões'}, disponível${count === 1 ? '' : 'is'} também aqui. Para mudá-las, edite o sistema de regras.`;
  });

  /** Quem usa a ação, e se o mestre de IA pode propô-la. */
  protected who(action: Action): string {
    const who = action.role === 'host' ? 'Só o anfitrião' : 'Jogadores, gastando a ação do turno';
    return action.llm ? `${who}; o mestre de IA pode propor.` : `${who}.`;
  }

  /** A frase da ação, ou o que a impede de aparecer (lacuna faltando, ou a conferência ainda não respondeu). */
  protected phrase(action: Action): string {
    const said = this.store.actionPhraseOf(action.id);
    if (said !== '') {
      return said;
    }
    return this.store.knownActions() === null
      ? 'A frase aparece quando a conferência responder.'
      : 'Complete as lacunas para ver a frase.';
  }

  protected needsAttention(index: number): boolean {
    return this.store.errorAt(`actions.${index}`) !== '';
  }
}
