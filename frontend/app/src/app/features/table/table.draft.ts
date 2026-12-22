import type { DraftView } from '@contract/api_responses';
import type { FeedDraft } from '@shared/game/feed';

/**
 * A narração em escrita como a tela a trata: lembra o que já mostrou, para o evento que chega depois não entrar de novo
 * (nem esperar a fila, nem refazer o fade), e só avisa de interrupção a quem chegou a ler alguma frase.
 */
export class DraftTracker {
  private text = '';
  private from = 0;

  /** A tela mostrou estas frases com a mesa na revisão `revision`. */
  see(pieces: readonly string[], revision: number): void {
    if (pieces.length > 0) {
      this.text = pieces.join(' ');
      this.from = revision;
    }
  }

  /** Se esta narração é a que a pessoa acabou de ler em pedaços; responde que sim uma vez só. */
  claims(narration: string): boolean {
    if (this.text === '' || !narration.startsWith(this.text)) {
      return false;
    }
    this.text = '';
    return true;
  }

  /** O que o feed mostra: nada enquanto a fila ainda conta a história (`idle` falso). */
  view(draft: DraftView | null, idle: boolean, revision: number): FeedDraft | null {
    if (draft === null || !idle) {
      return null;
    }
    if (!draft.interrupted) {
      return { pieces: draft.pieces, interrupted: false };
    }
    // Sem evento depois do que foi lido, não há resumo para apontar; com a mesa já adiante, o aviso ficou velho.
    const after = draft.after ?? 0;
    return this.text !== '' && after > this.from && revision <= after
      ? { pieces: [], interrupted: true }
      : null;
  }
}
