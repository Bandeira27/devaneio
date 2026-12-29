import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  booleanAttribute,
  effect,
  inject,
  input,
  output,
} from '@angular/core';
import { RouterLink, RouterLinkActive, type IsActiveMatchOptions } from '@angular/router';
import { DvBrand } from '@shared/ui/brand/brand';
import { DvEmblem } from '@shared/ui/emblem/emblem';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvTooltip } from '@shared/ui/tooltip/tooltip';
import type { SidebarModel } from './sidebar-nav';

/** O item é a própria página, com o trecho dela: "Rascunhos" e "Campanhas" são a mesma, e só um pode ser o atual. */
const HERE: IsActiveMatchOptions = {
  paths: 'exact',
  queryParams: 'exact',
  fragment: 'exact',
  matrixParams: 'ignored',
};
/** O item vale para as páginas embaixo dele. */
const UNDER = { exact: false };

/**
 * A barra de navegação do app: a marca, o início, as campanhas (a ativa abre as partes dela), a mesa atual e a
 * configuração, como `buildSidebar` os monta. Só mostra e leva: quem a hospeda escolhe o modelo, se está recolhida e
 * onde ela mora (coluna do computador ou folha do celular).
 *
 * Entradas: `model` e `collapsed` (só ícones). Saída: `navigated`, quando alguém escolhe um destino (a folha do celular
 * se fecha por ela). A largura é da própria barra (aberta ou só ícones) e ela ocupa a altura que receber, com rolagem
 * por dentro; a configuração fica no pé.
 *
 * Quando o modelo muda (navegou, ou a barra acabou de abrir), a lista rola, por dentro, até o item atual, para ele não
 * ficar abaixo da dobra numa campanha com o roteiro aberto; a página não se mexe.
 *
 * Estados: item atual (`aria-current="page"`, marca na borda e texto, não só cor), repouso, foco visível, `active` (apertado).
 * Recolhida: cada ícone ganha tooltip com o rótulo, que segue como texto para o leitor de tela, e as partes da
 * campanha ativa somem (a entrada dela leva à visão geral). Aberta: um tooltip só abre se o título está cortado.
 *
 * Teclado e leitor de tela: um `<nav>` com nome; grupos nomeados pelo título; a campanha ativa leva `aria-expanded`
 * (quando aberta). Tab percorre os links na ordem em que se leem. Sem movimento próprio: o ajuste de largura é
 * instantâneo, e o conteúdo da página não anima ao acompanhá-lo.
 */
@Component({
  selector: 'dv-sidebar',
  imports: [NgTemplateOutlet, RouterLink, RouterLinkActive, DvBrand, DvEmblem, DvIcon, DvTooltip],
  templateUrl: './sidebar.html',
  styleUrl: './sidebar.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.sidebar--collapsed]': 'collapsed()' },
})
export class DvSidebar {
  protected readonly HERE = HERE;
  protected readonly UNDER = UNDER;
  readonly model = input.required<SidebarModel>();
  /** Só os ícones, sem os rótulos à vista. */
  readonly collapsed = input(false, { transform: booleanAttribute });
  /** Alguém escolheu um destino (clicou ou apertou Enter num link). */
  readonly navigated = output();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  constructor() {
    effect(() => {
      this.model();
      // O roteador marca o item atual numa microtarefa depois de desenhar: espera por ela.
      afterNextRender(() => void Promise.resolve().then(() => this.revealCurrent()), {
        injector: this.injector,
      });
    });
  }

  /** Rola a lista, e só ela, o mínimo para o item atual ficar à vista. */
  private revealCurrent(): void {
    const list = this.host.nativeElement.querySelector<HTMLElement>('.side');
    const current = list?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!list || !current) {
      return;
    }
    const room = list.getBoundingClientRect();
    const item = current.getBoundingClientRect();
    if (item.top < room.top) {
      list.scrollTop -= room.top - item.top;
    } else if (item.bottom > room.bottom) {
      list.scrollTop += item.bottom - room.bottom;
    }
  }
}
