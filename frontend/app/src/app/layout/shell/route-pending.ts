import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { CreatedCampaign } from '@core/catalog/created-campaign';
import { staysInEditor } from './same-editor';
import {
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationSkipped,
  NavigationStart,
  Router,
} from '@angular/router';

/** O que a tela diz (e o leitor de tela ouve) enquanto a troca de tela demora. */
export const OPENING_TEXT = 'Abrindo…';

/** Quanto a cobertura fica à vista, no mínimo, depois que aparece (ms): nem a troca mais rápida a deixa piscar. */
export const MIN_VISIBLE_MS = 600;

/**
 * Diz o estado da navegação em curso. `busy` vale do começo ao fim de toda navegação (é o `aria-busy` da região
 * principal). `visible` é a cobertura da troca de tela (a chave): liga **na hora** em que a navegação começa e só desliga
 * quando ela acaba **e** já passaram `MIN_VISIBLE_MS`; passando disso, cai no instante em que a navegação acaba. A
 * navegação ignorada (mesma URL) e a de dentro do editor de uma campanha (outro item, outra aba) não cobrem nada, porque a
 * tela não muda. Só informa: quem desenha é o `Shell`.
 */
@Injectable()
export class RoutePending {
  /** Há uma navegação em curso. */
  readonly busy = signal(false);
  /** A cobertura da troca de tela deve estar à vista. */
  readonly visible = signal(false);

  private hideTimer: ReturnType<typeof setTimeout> | undefined;
  private shownAt = 0;

  constructor() {
    const router = inject(Router);
    const created = inject(CreatedCampaign);
    const subscription = router.events.subscribe((event) => {
      if (event instanceof NavigationStart) {
        this.start(!staysInEditor(router.url, event.url, (id) => created.is(id)));
      } else if (event instanceof NavigationSkipped) {
        this.finish(true);
      } else if (
        event instanceof NavigationEnd ||
        event instanceof NavigationCancel ||
        event instanceof NavigationError
      ) {
        this.finish(false);
      }
    });
    inject(DestroyRef).onDestroy(() => {
      subscription.unsubscribe();
      clearTimeout(this.hideTimer);
    });
  }

  private start(cover: boolean): void {
    this.busy.set(true);
    if (!cover) {
      return; // se a chave da tela anterior ainda está à vista, ela termina no tempo dela
    }
    clearTimeout(this.hideTimer);
    this.hideTimer = undefined;
    if (!this.visible()) {
      this.shownAt = Date.now();
      this.visible.set(true);
    }
  }

  /** `now`: tira a cobertura já, sem esperar o mínimo (a navegação ignorada nunca chegou a mudar a tela). */
  private finish(now: boolean): void {
    this.busy.set(false);
    clearTimeout(this.hideTimer);
    const left = now ? 0 : MIN_VISIBLE_MS - (Date.now() - this.shownAt);
    if (left <= 0) {
      this.hideTimer = undefined;
      this.visible.set(false);
    } else {
      this.hideTimer = setTimeout(() => {
        this.hideTimer = undefined;
        this.visible.set(false);
      }, left);
    }
  }
}
