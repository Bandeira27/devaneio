import { Injectable, signal } from '@angular/core';

/** Por que um toast fechou: o tempo acabou, a pessoa usou a ação, o dispensou, ou outro tomou o lugar dele. */
export type ToastCloseReason = 'expired' | 'action' | 'dismissed' | 'replaced';

/** O que um toast mostra e o que acontece com ele. */
export interface ToastOptions {
  /** O texto, uma frase curta no vocabulário do jogo. */
  message: string;
  /** A única ação do toast (desfazer); roda ao ser usada e o toast fecha. */
  action?: { label: string; run: () => void };
  /** Um toast novo com a mesma chave fecha o anterior (`replaced`): o aviso é um só por assunto. */
  key?: string;
  /** Leva o foco à ação ao aparecer: para quando o elemento que tinha o foco saiu da tela com a ação. */
  focus?: boolean;
  /** Avisa quem abriu que o toast fechou, e por quê. */
  onClose?: (reason: ToastCloseReason) => void;
}

/** Um toast na tela. */
export interface ToastItem {
  readonly id: number;
  readonly message: string;
  readonly action?: { label: string; run: () => void };
  /** Pede o foco na ação (a região o consome uma vez). */
  readonly focus: boolean;
}

/** No máximo quantos toasts ficam à vista: o mais antigo cede o lugar. */
const MAX_VISIBLE = 3;
/** O mínimo que um toast fica (ms), e quanto cada caractere acrescenta: dá tempo de ler e de usar a ação. */
const MIN_MS = 8000;
const PER_CHAR_MS = 50;
/** Quanto ainda sobra, no mínimo, quando o ponteiro ou o foco sai de cima do toast. */
const AFTER_RELEASE_MS = 3000;

interface Entry {
  options: ToastOptions;
  timer: ReturnType<typeof setTimeout> | undefined;
  remaining: number;
  startedAt: number;
}

/** Quanto tempo (ms) um toast com esta frase fica na tela. */
export function toastDuration(message: string): number {
  return Math.max(MIN_MS, MIN_MS - 3000 + PER_CHAR_MS * message.length);
}

/**
 * Toasts: confirmação passageira de uma ação, com no máximo uma ação (desfazer). **Nunca** para erro nem para o que
 * exige ação (esses ficam no aviso, na página, e não somem sozinhos; rule 13). O toast fica o tempo de ler a frase (no
 * mínimo 8 s), **pausa** enquanto o ponteiro ou o foco estão sobre ele, e só some sozinho depois disso. Quem mostra é a
 * `dv-toast-region`, no shell.
 */
@Injectable({ providedIn: 'root' })
export class Toasts {
  /** Os toasts à vista, do mais antigo ao mais novo. */
  readonly items = signal<readonly ToastItem[]>([]);
  private readonly entries = new Map<number, Entry>();
  private next = 0;

  /** Mostra um toast e devolve o id dele. */
  show(options: ToastOptions): number {
    if (options.key !== undefined) {
      for (const [id, entry] of this.entries) {
        if (entry.options.key === options.key) {
          this.close(id, 'replaced');
        }
      }
    }
    const id = this.next++;
    const remaining = toastDuration(options.message);
    const entry: Entry = { options, timer: undefined, remaining, startedAt: 0 };
    this.entries.set(id, entry);
    this.items.update((items) => [
      ...items,
      { id, message: options.message, action: options.action, focus: options.focus === true },
    ]);
    this.start(id);
    while (this.items().length > MAX_VISIBLE) {
      const oldest = this.items()[0];
      if (oldest === undefined) {
        break;
      }
      this.close(oldest.id, 'replaced');
    }
    return id;
  }

  /** Fecha um toast, avisando quem o abriu. Fechar o que já fechou não faz nada. */
  close(id: number, reason: ToastCloseReason): void {
    const entry = this.entries.get(id);
    if (entry === undefined) {
      return;
    }
    clearTimeout(entry.timer);
    this.entries.delete(id);
    this.items.update((items) => items.filter((item) => item.id !== id));
    entry.options.onClose?.(reason);
  }

  /** Usa a ação do toast: roda e fecha (`action`). */
  runAction(id: number): void {
    const action = this.entries.get(id)?.options.action;
    this.close(id, 'action');
    action?.run();
  }

  /** O ponteiro ou o foco está sobre o toast: o tempo para. */
  hold(id: number): void {
    const entry = this.entries.get(id);
    if (entry === undefined || entry.timer === undefined) {
      return;
    }
    clearTimeout(entry.timer);
    entry.timer = undefined;
    entry.remaining = Math.max(AFTER_RELEASE_MS, entry.remaining - (Date.now() - entry.startedAt));
  }

  /** Saiu de cima do toast: o tempo volta a correr (com um mínimo, para dar tempo de reagir). */
  release(id: number): void {
    const entry = this.entries.get(id);
    if (entry !== undefined && entry.timer === undefined) {
      this.start(id);
    }
  }

  /** A região já levou o foco à ação deste toast. */
  consumeFocus(id: number): void {
    this.items.update((items) =>
      items.map((item) => (item.id === id ? { ...item, focus: false } : item)),
    );
  }

  private start(id: number): void {
    const entry = this.entries.get(id);
    if (entry === undefined) {
      return;
    }
    entry.startedAt = Date.now();
    entry.timer = setTimeout(() => this.close(id, 'expired'), entry.remaining);
  }
}
