import { ChangeDetectionStrategy, Component, booleanAttribute, input } from '@angular/core';
import { DvMidir } from '../midir/midir';

/** O tamanho da marca: no cabeçalho (`md`) ou na abertura de uma tela (`lg`). */
export type BrandSize = 'md' | 'lg';

/**
 * A marca do Devaneio: o ícone da Midir (`dv-midir`) e o nome. O ícone é decoração (`aria-hidden`) e o nome é o que o leitor
 * de tela lê. Usada no cabeçalho e na abertura de tela.
 *
 * Contrato: entradas `size` (`md` padrão, `lg`) e `compact` (só o ícone; o nome continua para o leitor de tela, escondido
 * só da vista, para a barra lateral recolhida); sem estados nem teclado (quem a envolve num link a torna clicável);
 * sem movimento; em tela estreita não quebra (uma linha).
 */
@Component({
  selector: 'dv-brand',
  imports: [DvMidir],
  templateUrl: './brand.html',
  styleUrl: './brand.css',
  host: { '[class]': "'brand--' + size()", '[class.brand--compact]': 'compact()' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DvBrand {
  readonly size = input<BrandSize>('md');
  /** Só o ícone, sem o nome à vista. */
  readonly compact = input(false, { transform: booleanAttribute });
}
