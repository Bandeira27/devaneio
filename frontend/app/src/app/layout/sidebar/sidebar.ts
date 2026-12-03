import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, booleanAttribute, input, output } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { DvBrand } from '@shared/ui/brand/brand';
import { DvEmblem } from '@shared/ui/emblem/emblem';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvTooltip } from '@shared/ui/tooltip/tooltip';
import type { SidebarModel } from './sidebar-nav';

/**
 * A barra de navegação do app: a marca, o início, as campanhas (a ativa abre as partes dela), a mesa atual e a
 * configuração, como `buildSidebar` os monta. Só mostra e leva: quem a hospeda escolhe o modelo, se está recolhida e
 * onde ela mora (coluna do computador ou folha do celular).
 *
 * Entradas: `model` e `collapsed` (só ícones). Saída: `navigated`, quando alguém escolhe um destino (a folha do celular
 * se fecha por ela). A largura é da própria barra (aberta ou só ícones) e ela ocupa a altura que receber, com rolagem
 * por dentro; a configuração fica no pé.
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
  readonly model = input.required<SidebarModel>();
  /** Só os ícones, sem os rótulos à vista. */
  readonly collapsed = input(false, { transform: booleanAttribute });
  /** Alguém escolheu um destino (clicou ou apertou Enter num link). */
  readonly navigated = output();
}
