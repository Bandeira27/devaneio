import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  booleanAttribute,
  computed,
  inject,
  input,
} from '@angular/core';
import { DvBrand } from '../brand/brand';
import { PENDING_SHOW_AFTER_MS, pendingGate } from '../pending-gate';
import { DvIcon, type IconName } from '../icon/icon';
import { EmptyChest } from './empty-chest';
import { DvOrnament } from '../ornament/ornament';

/** O que a tela está dizendo: carregando, vazio, erro ou indisponível. */
export type StateKind = 'loading' | 'empty' | 'error' | 'unavailable';

/**
 * O estado de uma tela ou de uma região: carregando (três pontos de fumaça e `role="status"`; só aparece depois de 300 ms
 * de espera, guardando o lugar e ficando na árvore de acessibilidade, e some assim que a espera acaba), vazio,
 * erro (`role="alert"`) ou indisponível. A mensagem é o conteúdo; uma ação opcional (tentar de novo, voltar) entra
 * em `[dvStateAction]`. Com `cover`, vira a abertura de uma tela, com a altura de uma tela e centralizada, e o carregamento
 * aparece na hora (a espera de 300 ms vale só para o carregamento de dentro de uma região). Carregando
 * com `cover` é só a chave girando (`public/sprites/chave.png`, de `tools/gerar_chave.py`): a mensagem continua no
 * `role="status"`, mas só para o leitor de tela. Com `chest`, o vazio é um baú aberto, centrado: a mensagem diz o que falta,
 * `[dvStateHint]` explica e a ação oferece o próximo passo. Os outros estados com `cover` mantêm a marca, o ícone e a mensagem.
 */
@Component({
  selector: 'dv-state',
  imports: [DvBrand, DvIcon, DvOrnament, EmptyChest],
  templateUrl: './state.html',
  styleUrl: './state.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class]': "'state state--' + kind()",
    '[class.state--cover]': 'cover()',
    '[class.state--chest]': 'chest()',
    '[class.state--waiting]': 'waiting()',
    '[attr.role]': 'role()',
  },
})
export class DvState {
  readonly kind = input<StateKind>('empty');
  /** Tela cheia de abertura, centralizada: carregando mostra só a chave; os outros estados, a marca e a mensagem. */
  readonly cover = input(false, { transform: booleanAttribute });
  /** Vazio que ocupa a tela ou a seção: o baú aberto, com a mensagem e a ação centradas. Num espaço pequeno, não use. */
  readonly chest = input(false, { transform: booleanAttribute });
  private readonly loading = computed(() => this.kind() === 'loading');
  /** Abertura de tela carregando: a chave no lugar dos pontos e da mensagem (que fica só para o leitor de tela). */
  protected readonly keyed = computed(() => this.cover() && this.loading());
  private readonly shown = pendingGate(this.loading, {
    showAfterMs: PENDING_SHOW_AFTER_MS,
    minVisibleMs: 0,
  });
  /**
   * Carregando ainda dentro da espera: fica fora de vista (guardando o lugar), para o que chega logo não piscar. A
   * abertura de tela (`cover`) não espera: o shell já a cobre por ao menos 600 ms, e uma lacuna em branco entre a
   * cobertura e a chave da própria tela seria pior que a chave.
   */
  protected readonly waiting = computed(() => this.loading() && !this.cover() && !this.shown());
  protected readonly icon = computed<IconName>(() => {
    const kind = this.kind();
    return kind === 'error' ? 'danger' : kind === 'unavailable' ? 'warn' : 'info';
  });
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly role = computed(() => {
    const kind = this.kind();
    return kind === 'error'
      ? 'alert'
      : kind === 'loading' || kind === 'unavailable'
        ? 'status'
        : null;
  });

  constructor() {
    afterRenderEffect(() => {
      if (this.keyed()) {
        this.syncKey();
      }
    });
  }

  /**
   * Põe a chave na fase do relógio do documento (`startTime = 0`): toda chave, em qualquer tela, fica no mesmo quadro
   * no mesmo instante. Assim a chave do shell que sai e a da tela que entra, uma sobre a outra, são o mesmo desenho, e a
   * troca é só a dissolução da cobertura. Sem `getAnimations` (jsdom), a chave gira sem a sincronia.
   */
  private syncKey(): void {
    const sheet = this.element.nativeElement.querySelector('.key__sheet');
    if (!sheet || typeof sheet.getAnimations !== 'function') {
      return;
    }
    for (const animation of sheet.getAnimations()) {
      animation.startTime = 0;
    }
  }
}
