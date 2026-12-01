import { ComponentPortal } from '@angular/cdk/portal';
import { Overlay, type OverlayRef } from '@angular/cdk/overlay';
import { booleanAttribute, DestroyRef, Directive, ElementRef, inject, input } from '@angular/core';
import { DvTooltipPanel } from './tooltip-panel';

/** Quanto o ponteiro espera sobre o elemento antes do balão abrir (o foco de teclado abre na hora). */
const SHOW_DELAY_MS = 500;
/** Quanto o balão espera para fechar depois que o ponteiro sai, para dar tempo de passar para ele. */
const HIDE_DELAY_MS = 150;

let nextId = 0;

/**
 * Tooltip: um rótulo curto num balão, ao pousar o ponteiro ou ao focar o elemento pelo teclado. **Só apoio**: nada
 * essencial mora nele (rule 13), então não abre no toque; quem usa toque tem o próprio rótulo do elemento.
 *
 * - `dvTooltip="texto"`: o texto. Sem valor (`dvTooltip`), usa o `aria-label` do elemento, que é o caso do botão só
 *   com ícone. O `aria-label` continua sendo o nome acessível; o balão não o substitui.
 * - `dvTooltipIfClipped`: só abre se o texto do elemento está cortado (reticências), para mostrar o inteiro.
 *
 * Teclado e leitor de tela: abre no foco por teclado (não ao clicar), fecha ao sair do foco e com `Esc`, que fecha só o
 * balão e não a folha por baixo. Se o texto do balão não é o nome nem o texto visível do elemento, o balão entra no
 * `aria-describedby` dele (junto do que já houver) enquanto estiver aberto. Persistente e dispensável (WCAG 1.4.13): continua aberto com o
 * ponteiro sobre o elemento ou sobre o próprio balão, e só fecha ao sair de ambos, com `Esc`, ao perder o foco ou ao clicar no elemento (que pode mudar de lugar).
 * O balão aparece com uma opacidade de entrada (`--dv-duration-fast`), sem animação de saída.
 */
@Directive({
  selector: '[dvTooltip]',
  host: {
    '(pointerenter)': 'onPointerEnter($event)',
    '(pointerleave)': 'scheduleHide()',
    '(pointerdown)': 'hide()',
    '(focus)': 'onFocus()',
    '(blur)': 'hide()',
  },
})
export class DvTooltip {
  /** O texto do balão; vazio usa o `aria-label` do elemento. */
  readonly dvTooltip = input('');
  /** Só abre quando o texto do elemento está cortado. */
  readonly dvTooltipIfClipped = input(false, { transform: booleanAttribute });

  private readonly overlay = inject(Overlay);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly id = `dv-tooltip-${nextId++}`;
  private ref: OverlayRef | null = null;
  private showTimer: ReturnType<typeof setTimeout> | undefined;
  private hideTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.hide());
  }

  protected onPointerEnter(event: PointerEvent): void {
    if (event.pointerType === 'touch') {
      return;
    }
    clearTimeout(this.hideTimer);
    if (this.ref === null) {
      clearTimeout(this.showTimer);
      this.showTimer = setTimeout(() => this.show(), SHOW_DELAY_MS);
    }
  }

  protected onFocus(): void {
    if (this.focusedByKeyboard()) {
      this.show();
    }
  }

  /** Fecha o balão depois de uma pequena espera (o ponteiro pode estar indo para ele). */
  protected scheduleHide(): void {
    clearTimeout(this.showTimer);
    clearTimeout(this.hideTimer);
    this.hideTimer = setTimeout(() => this.hide(), HIDE_DELAY_MS);
  }

  /** Fecha o balão agora. */
  protected hide(): void {
    clearTimeout(this.showTimer);
    clearTimeout(this.hideTimer);
    this.unlinkDescription();
    const ref = this.ref;
    this.ref = null; // antes de descartar: o `detachments` abaixo volta aqui
    ref?.dispose();
  }

  private show(): void {
    clearTimeout(this.hideTimer);
    const text = (this.dvTooltip() || this.host.getAttribute('aria-label') || '').trim();
    if (this.ref !== null || text === '' || (this.dvTooltipIfClipped() && !this.clipped())) {
      return;
    }
    const ref = this.overlay.create({
      positionStrategy: this.overlay
        .position()
        .flexibleConnectedTo(this.host)
        .withPositions([
          { originX: 'center', originY: 'top', overlayX: 'center', overlayY: 'bottom' },
          { originX: 'center', originY: 'bottom', overlayX: 'center', overlayY: 'top' },
        ])
        .withPush(true),
      scrollStrategy: this.overlay.scrollStrategies.close(),
    });
    const panel = ref.attach(new ComponentPortal(DvTooltipPanel));
    panel.setInput('text', text);
    panel.setInput('panelId', this.id);
    panel.changeDetectorRef.detectChanges();
    ref.overlayElement.addEventListener('pointerenter', () => clearTimeout(this.hideTimer));
    ref.overlayElement.addEventListener('pointerleave', () => this.scheduleHide());
    ref.keydownEvents().subscribe((event) => {
      if (event.key === 'Escape') {
        this.hide();
      }
    });
    ref.detachments().subscribe(() => this.hide());
    this.ref = ref;
    if (text !== this.host.getAttribute('aria-label') && text !== this.host.textContent.trim()) {
      this.linkDescription();
    }
  }

  /** Acrescenta o balão ao `aria-describedby` que o elemento já tenha. */
  private linkDescription(): void {
    const own = this.host.getAttribute('aria-describedby');
    this.host.setAttribute('aria-describedby', own ? `${own} ${this.id}` : this.id);
  }

  /** Tira só o balão do `aria-describedby`, deixando o que o elemento já tinha. */
  private unlinkDescription(): void {
    const rest = (this.host.getAttribute('aria-describedby') ?? '')
      .split(/\s+/)
      .filter((id) => id !== '' && id !== this.id);
    if (rest.length > 0) {
      this.host.setAttribute('aria-describedby', rest.join(' '));
    } else {
      this.host.removeAttribute('aria-describedby');
    }
  }

  /** O texto do elemento passa do espaço que ele tem (reticências)? */
  private clipped(): boolean {
    return (
      this.host.scrollHeight > this.host.clientHeight + 1 ||
      this.host.scrollWidth > this.host.clientWidth + 1
    );
  }

  /** O foco veio do teclado? Sem suporte a `:focus-visible`, vale como se viesse. */
  private focusedByKeyboard(): boolean {
    try {
      return this.host.matches(':focus-visible');
    } catch {
      return true;
    }
  }
}
