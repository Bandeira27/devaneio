import { ElementRef, Signal, effect } from '@angular/core';

/**
 * A mesa está na disposição larga (lateral e história lado a lado)? Quem decide é o CSS, pela largura do quadro da mesa, e
 * avisa em `--table-wide` (herdada pelos elementos de dentro); aqui só se lê, para não repetir o ponto de quebra.
 */
function isTableWide(element: HTMLElement): boolean {
  return getComputedStyle(element).getPropertyValue('--table-wide').trim() === '1';
}

/** A mesa está em três colunas? Mesma ideia: `--table-three`, publicada pelo CSS. */
function isTableThree(element: HTMLElement): boolean {
  return getComputedStyle(element).getPropertyValue('--table-three').trim() === '1';
}

/**
 * Mede a linha de situação presa no topo (só no celular) e publica a altura em `--dv-situation-height`, para o que
 * ganha foco ao voltar com Shift+Tab não ficar escondido embaixo dela (`scroll-padding-top` em `styles/base.css`).
 */
export function publishSituationHeight(bar: Signal<ElementRef<HTMLElement> | undefined>): void {
  effect((onCleanup) => {
    const element = bar()?.nativeElement;
    if (!element || typeof ResizeObserver === 'undefined') {
      return;
    }
    const root = document.documentElement;
    const publish = (): void => {
      root.style.setProperty(
        '--dv-situation-height',
        isTableWide(element) ? '0px' : `${element.offsetHeight}px`,
      );
    };
    const observer = new ResizeObserver(publish);
    observer.observe(element);
    publish();
    onCleanup(() => {
      observer.disconnect();
      root.style.removeProperty('--dv-situation-height');
    });
  });
}

/**
 * Mede a cena e o grupo (`side`) e a barra de ações (`dock`) da lateral da mesa na tela larga e publica as alturas em
 * `--dv-rail-side-height` e `--dv-rail-dock-height`. As duas peças ficam presas juntas: a barra de ações cola logo abaixo
 * da cena (por margem e por `top`), e a cena, se não couber na janela com a barra embaixo dela, corre com a página (sem rolagem própria).
 *
 * Também publica `data-table-three` na raiz (a mesa está em três colunas).
 */
export function publishRailHeights(
  side: Signal<ElementRef<HTMLElement> | undefined>,
  dock: Signal<ElementRef<HTMLElement> | undefined>,
): void {
  effect((onCleanup) => {
    const sideElement = side()?.nativeElement;
    const dockElement = dock()?.nativeElement;
    if (!sideElement || !dockElement || typeof ResizeObserver === 'undefined') {
      return;
    }
    const root = document.documentElement;
    const publish = (): void => {
      const wide = isTableWide(sideElement);
      root.toggleAttribute('data-table-three', isTableThree(sideElement)); // o cartão da conversa (chat-dock.css) a lê
      root.style.setProperty(
        '--dv-rail-side-height',
        wide ? `${sideElement.offsetHeight}px` : '0px',
      );
      root.style.setProperty(
        '--dv-rail-dock-height',
        wide ? `${dockElement.offsetHeight}px` : '0px',
      );
    };
    const observer = new ResizeObserver(publish);
    observer.observe(sideElement);
    observer.observe(dockElement);
    window.addEventListener('resize', publish);
    publish();
    onCleanup(() => {
      observer.disconnect();
      window.removeEventListener('resize', publish);
      root.removeAttribute('data-table-three');
      root.style.removeProperty('--dv-rail-side-height');
      root.style.removeProperty('--dv-rail-dock-height');
    });
  });
}
