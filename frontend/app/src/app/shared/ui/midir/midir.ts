import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** A forma da Midir: a ilustração no medalhão (com as estrelas) ou o ícone, sobre um disco escuro com aro de bronze. */
export type MidirVariant = 'illustration' | 'icon';

/** A figura no quadro da ilustração, dentro do medalhão, com folga para o aro. */
const FIT_ILLUSTRATION = 'translate(64 64) scale(0.8) translate(-64 -65)';

/** A figura no quadro do ícone: maior que na ilustração, porque o disco não tem estrelas e o tamanho pequeno pede mais corpo. */
const FIT_ICON = 'translate(64 64) scale(0.86) translate(-64 -65)';

/**
 * A Midir, o mascote do Devaneio: uma cobra de bronze enrolada num cajado, com um d20 na ponta e o olho em brasa. É um SVG
 * inline (sem imagem), com as cores só de tokens (`var(--dv-...)`), então muda junto com o tema. O traçado do corpo (largura
 * que afina, losangos, sombra em blocos duros) foi gerado por um cálculo de curvas e vem pronto no `midir.html`; é o desenho
 * que se edita, não o cálculo. O quadro é o do cajado (128 por 128, com o eixo do cajado em x = 64).
 *
 * Contrato: entradas `variant` (`illustration` padrão, com o medalhão e as estrelas; `icon`, sobre um disco escuro com aro de
 * bronze, que fica igual sobre qualquer fundo porque o contorno do desenho é quase da cor do fundo escuro) e `label` (o nome
 * acessível). Sem `label` é decoração (`aria-hidden`), o caso da marca ao lado do nome "Devaneio"; com `label` é uma imagem
 * (`role="img"`). Sem estados, teclado nem movimento. O tamanho vem de quem a usa, pelo `font-size` (1em de largura, quadrada);
 * encolhe se a coluna for mais estreita (`max-inline-size`).
 */
@Component({
  selector: 'dv-midir',
  templateUrl: './midir.html',
  styleUrl: './midir.css',
  host: {
    '[class]': "'midir--' + variant()",
    '[attr.role]': "label() ? 'img' : null",
    '[attr.aria-label]': 'label()',
    '[attr.aria-hidden]': "label() ? null : 'true'",
  },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DvMidir {
  readonly variant = input<MidirVariant>('illustration');
  /** O nome que o leitor de tela lê; vazio faz da Midir uma decoração. */
  readonly label = input<string | null>(null);

  protected readonly fit = computed(() =>
    this.variant() === 'icon' ? FIT_ICON : FIT_ILLUSTRATION,
  );
}
