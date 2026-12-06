import { Injectable, signal } from '@angular/core';

/** Por que um toast fechou: o tempo acabou, a pessoa usou a ação, o dispensou, ou outro tomou o lugar dele. */
export type ToastCloseReason = 'expired' | 'action' | 'dismissed' | 'replaced';

/** O que um toast mostra e o que acontece com ele. */
export interface ToastOptions {
  /** O texto, uma frase curta no vocabulário do jogo. */
  message: string;
  /** A única ação do toast (desfazer); roda ao ser usada e o toast fecha. */
  action?: { label: string; run: () => void };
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

/** O mínimo que um toast fica (ms): curto para uma confirmação, mais longo quando há uma ação para usar. */
const MIN_MS = 5000;
const MIN_WITH_ACTION_MS = 8000;
/** Quanto cada caractere acrescenta ao tempo de ler; vale a partir do que passa do mínimo. */
const PER_CHAR_MS = 50;
const READ_LEAD_MS = 3000;
/** Quanto ainda sobra, no mínimo, quando o ponteiro ou o foco sai de cima do toast. */
const AFTER_RELEASE_MS = 3000;

interface Entry {
  options: ToastOptions;
  timer: ReturnType<typeof setTimeout> | undefined;
  remaining: number;
  startedAt: number;
}

/** Quanto tempo (ms) um toast com esta frase fica na tela; com ação (desfazer) fica mais. */
export function toastDuration(message: string, hasAction: boolean): number {
  const min = hasAction ? MIN_WITH_ACTION_MS : MIN_MS;
  return Math.max(min, min - READ_LEAD_MS + PER_CHAR_MS * message.length);
}

/**
 * Toasts: confirmação passageira de uma ação, com no máximo uma ação (desfazer). **Nunca** para erro nem para o que
 * exige ação (esses ficam no aviso, na página, e não somem sozinhos; rule 13). **Há um por vez**: o novo toma o lugar do
 * anterior (que fecha como `replaced`), então ações em sequência não empilham. O toast fica o tempo de ler a frase (no
 * mínimo 5 s, 8 s com ação), **pausa** enquanto o ponteiro ou o foco estão sobre ele, e só some sozinho depois disso.
 * Quem mostra é a `dv-toast-region`, no shell.
 */
@Injectable({ providedIn: 'root' })
export class Toasts {
  /** O toast à vista (no máximo um; a lista facilita a saída animada da região). */
  readonly items = signal<readonly ToastItem[]>([]);
  private readonly entries = new Map<number, Entry>();
  private next = 0;

  /** Mostra um toast e devolve o id dele. */
  show(options: ToastOptions): number {
    for (const id of [...this.entries.keys()]) {
      this.close(id, 'replaced');
    }
    const id = this.next++;
    const remaining = toastDuration(options.message, options.action !== undefined);
    const entry: Entry = { options, timer: undefined, remaining, startedAt: 0 };
    this.entries.set(id, entry);
    this.items.update((items) => [
      ...items,
      { id, message: options.message, action: options.action, focus: options.focus === true },
    ]);
    this.start(id);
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
