import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom, type Subscription } from 'rxjs';
import type { Campaign, CampaignDraft, LlmSettingsView } from '@contract/api_responses';
import { ApiClient } from '@core/api/api-client';
import { ApiFailure, messageOf } from '@core/api/api-failure';
import { ConfirmSheet } from '@shared/ui/confirm/confirm-sheet';
import { Sheet } from '@shared/ui/sheet/sheet';
import { EditorStore } from './editor.store';

/** O tamanho máximo do texto da ideia: o mesmo do servidor (`MAX_IDEA_CHARS`). */
export const IDEA_MAX = 4000;

const plural = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`;

/** Quantos problemas a tela lista (o resto vira "e mais N"): o aviso não cresce sem limite. */
const MAX_SHOWN = 5;

/** Os problemas que o servidor lista na mensagem de `draft_invalid`, depois dos dois-pontos, separados por "; ". */
function problemsOf(message: string): string[] {
  const at = message.indexOf(': ');
  const rest = at < 0 ? '' : message.slice(at + 2);
  const items = rest
    .split('; ')
    .map((item) => item.trim())
    .filter((item) => item !== '')
    .map((item) => {
      const capital = item.charAt(0).toUpperCase() + item.slice(1);
      return /[.!?…]$/.test(capital) ? capital : `${capital}.`;
    });
  const hidden = items.length - MAX_SHOWN;
  return hidden > 0
    ? [...items.slice(0, MAX_SHOWN), `E mais ${plural(hidden, 'problema', 'problemas')}.`]
    : items;
}

/** "6 locais, 8 conexões, 4 NPCs e 7 fatos": só o que o rascunho tem, de modo que o autor sabe o que revisar. */
export function describeDraft(campaign: Campaign): string {
  const pairs = new Set<string>();
  for (const place of campaign.locations) {
    for (const other of place.connections) {
      pairs.add([place.id, other].sort().join('\n'));
    }
  }
  const parts = [
    [campaign.locations.length, 'local', 'locais'],
    [pairs.size, 'conexão', 'conexões'],
    [campaign.npcs.length, 'NPC', 'NPCs'],
    [campaign.factions.length, 'facção', 'facções'],
    [campaign.beats.length, 'marco', 'marcos'],
    [campaign.facts.length, 'fato', 'fatos'],
  ] as const;
  const shown = parts
    .filter(([count]) => count > 0)
    .map(([count, one, many]) => plural(count, one, many));
  return shown.length < 2 ? shown.join('') : `${shown.slice(0, -1).join(', ')} e ${shown.at(-1)}`;
}

/**
 * "Começar de um texto": o estado de pedir ao mestre de IA um rascunho de campanha, vizinho do `EditorStore`. O texto
 * da ideia mora aqui, então sobrevive a erro, a cancelar e a voltar ao formulário. O que a IA montou abre no
 * roteiro como campanha nova, que se salva como rascunho e o autor revisa e finaliza como qualquer outra.
 */
@Injectable()
export class EditorDraft {
  private readonly api = inject(ApiClient);
  private readonly store = inject(EditorStore);
  private readonly sheet = inject(Sheet);

  /** A configuração do mestre de IA, ou `null` se ainda não veio (ou não deu para saber: então nada é oferecido). */
  readonly llm = signal<LlmSettingsView | null>(null);
  /** A tela do texto (`text`) ou o roteiro (`form`). */
  readonly mode = signal<'form' | 'text'>('form');
  readonly idea = signal('');
  readonly generating = signal(false);
  readonly error = signal('');
  readonly problems = signal<string[]>([]);
  /** O roteiro aberto é um rascunho da IA, ainda não gravado. */
  readonly fromDraft = signal(false);
  readonly summary = signal('');
  private request: Subscription | undefined;

  constructor() {
    // Sair da tela no meio da geração solta o pedido deste lado (o servidor termina sozinho).
    inject(DestroyRef).onDestroy(() => this.request?.unsubscribe());
  }

  readonly known = computed(() => this.llm() !== null);
  readonly available = computed(() => {
    const llm = this.llm();
    return llm !== null && llm.source !== 'none' && !llm.disabled;
  });
  readonly address = computed(() => this.llm()?.base_url ?? '');
  /** A dica do campo: como escrever e quanto já foi (o contador fica junto do campo para o leitor de tela). */
  readonly hint = computed(
    () =>
      'Uma frase já serve. Pode incluir segredos: a IA põe nas notas privadas ou em fatos que se revelam durante o jogo. ' +
      `${this.idea().length.toLocaleString('pt-BR')} de ${IDEA_MAX.toLocaleString('pt-BR')} caracteres.`,
  );
  readonly canGenerate = computed(
    () => !this.generating() && this.idea().trim() !== '' && this.idea().length <= IDEA_MAX,
  );

  /** Pergunta ao servidor se há mestre de IA (só numa campanha nova em branco). */
  async load(): Promise<void> {
    try {
      this.llm.set(await firstValueFrom(this.api.editorLlmSettings()));
    } catch {
      this.llm.set(null); // sem saber, o cartão não aparece: o autor continua montando à mão
    }
  }

  open(): void {
    this.error.set('');
    this.problems.set([]);
    this.mode.set('text');
  }

  /** Volta ao formulário em branco, sem perder o texto escrito. */
  closeText(): void {
    this.mode.set('form');
  }

  generate(): void {
    if (!this.canGenerate()) {
      return;
    }
    this.error.set('');
    this.problems.set([]);
    this.generating.set(true);
    this.request = this.api.editorGenerate(this.idea().trim()).subscribe({
      next: (draft) => this.adopt(draft),
      error: (error: unknown) => this.fail(error),
    });
  }

  /** Interrompe o pedido deste lado e devolve o texto editável. */
  cancel(): void {
    this.request?.unsubscribe();
    this.generating.set(false);
  }

  /** Volta ao texto; o rascunho ainda não gravado se perde, então pede confirmação. */
  async backToText(): Promise<void> {
    if (this.store.dirty()) {
      const ok = await this.sheet.open<boolean>(ConfirmSheet, {
        label: 'Descartar o rascunho',
        data: {
          title: 'Descartar o rascunho?',
          text: 'Se voltar ao texto, o que a IA montou e você mudou se perde; o seu texto continua aqui.',
          action: 'Descartar',
        },
      });
      if (ok !== true) {
        return;
      }
    }
    this.store.discardDraft();
    this.fromDraft.set(false);
    this.open();
  }

  private adopt(draft: CampaignDraft): void {
    this.generating.set(false);
    this.store.adoptDraft(draft.campaign);
    this.summary.set(describeDraft(draft.campaign));
    this.fromDraft.set(true);
    this.mode.set('form');
  }

  private fail(error: unknown): void {
    this.generating.set(false);
    if (error instanceof ApiFailure && error.code === 'draft_invalid') {
      this.error.set(
        'A IA devolveu uma campanha com problemas, então nada foi aberto no roteiro. Seu texto continua aqui.',
      );
      this.problems.set(problemsOf(error.message));
    } else if (error instanceof ApiFailure && error.code === 'llm_disabled') {
      this.error.set('O mestre de IA não está configurado. Configure-o e tente de novo.');
    } else {
      this.error.set(messageOf(error));
    }
  }
}
