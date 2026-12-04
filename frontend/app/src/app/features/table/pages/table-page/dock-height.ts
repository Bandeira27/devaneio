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
 * Mede a barra de ações e publica a altura em `--dv-dock-height` na raiz do documento, para a rolagem e o foco pararem
 * acima dela (`scroll-padding-bottom` em `styles/base.css`). Só na disposição estreita a barra cobre o pé da tela; na larga ela
 * fica numa coluna e a altura é zero. Chamar no construtor (precisa de contexto de injeção); limpa ao destruir.
 */
export function publishDockHeight(dock: Signal<ElementRef<HTMLElement> | undefined>): void {
  effect((onCleanup) => {
    const element = dock()?.nativeElement;
    if (!element || typeof ResizeObserver === 'undefined') {
      return;
    }
    const root = document.documentElement;
    const publish = (): void => {
      root.style.setProperty(
        '--dv-dock-height',
        isTableWide(element) ? '0px' : `${element.offsetHeight}px`,
      );
    };
    const observer = new ResizeObserver(publish);
    observer.observe(element);
    publish();
    onCleanup(() => {
      observer.disconnect();
      root.style.removeProperty('--dv-dock-height');
    });
  });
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
 * da cena (por margem e por `top`), e a cena só rola por dentro se não couber na janela com a barra embaixo dela.
 *
 * Também publica `data-table-three` na raiz (a mesa está em três colunas) e `--dv-rail-top`: onde a lateral começa na página (com a página no topo, antes de ela grudar). A cena usa
 * esse número para caber na janela **desde a abertura**: sem ele a barra de ações, que vem logo abaixo da cena, abria
 * fora da tela em janelas baixas e só aparecia depois de rolar.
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
    const layout = sideElement.parentElement;
    const publish = (): void => {
      const top = layout ? layout.getBoundingClientRect().top + window.scrollY : 0;
      const wide = isTableWide(sideElement);
      root.toggleAttribute('data-table-three', isTableThree(sideElement)); // o cartão da conversa (chat-dock.css) a lê
      root.style.setProperty('--dv-rail-top', wide ? `${Math.round(top)}px` : '0px');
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
    // O que aparece acima da lateral (um aviso, um título que quebra) a empurra sem mudar o tamanho dela.
    const above = layout?.parentElement;
    if (above) {
      observer.observe(above);
    }
    window.addEventListener('resize', publish);
    publish();
    onCleanup(() => {
      observer.disconnect();
      window.removeEventListener('resize', publish);
      root.removeAttribute('data-table-three');
      root.style.removeProperty('--dv-rail-top');
      root.style.removeProperty('--dv-rail-side-height');
      root.style.removeProperty('--dv-rail-dock-height');
    });
  });
}
