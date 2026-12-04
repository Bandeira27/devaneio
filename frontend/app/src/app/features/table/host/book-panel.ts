import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { bookFilter } from '@shared/game/book';
import { DvBadge } from '@shared/ui/badge/badge';
import { DvButton } from '@shared/ui/button/button';
import { DvDisclosure } from '@shared/ui/disclosure/disclosure';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { DvPips } from '@shared/ui/pips/pips';
import { TableStore } from '../table.store';

type Part = 'locais' | 'npcs' | 'faccoes';

/**
 * O Livro do anfitrião: onde se consulta o mundo da campanha, sem sair da mesa. Locais (o atual marcado), NPCs (onde
 * estão, vida, se caíram, disposição, facção e notas privadas) e facções (metas, quem pertence a elas e notas
 * privadas), uma parte de cada vez, com busca por nome e descrição e, nos NPCs, o filtro de caídos (a busca e o filtro
 * valem para as três partes e ficam ao trocar de uma para outra). Só leitura: para mudar algo, as ferramentas do turno
 * e os comandos. Estados: sem nada na campanha, nenhum resultado e nenhum NPC caído; a contagem do resultado é
 * anunciada (`role="status"`). Teclado: os botões de parte e o filtro são botões com `aria-pressed`, e a busca é um
 * campo `search` com rótulo.
 */
@Component({
  selector: 'dv-book-panel',
  imports: [DvBadge, DvButton, DvDisclosure, DvField, DvInput, DvPips],
  templateUrl: './book-panel.html',
  styleUrls: ['./host-lists.css', './book-panel.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BookPanel {
  protected readonly store = inject(TableStore);
  protected readonly fieldValue = fieldValue;
  protected readonly part = signal<Part>('npcs');
  protected readonly query = signal('');
  protected readonly onlyDown = signal(false);

  protected readonly parts = computed(() => {
    const book = this.store.book();
    return [
      { id: 'npcs', label: 'NPCs', total: book?.npcs.length ?? 0 },
      { id: 'locais', label: 'Locais', total: book?.locations.length ?? 0 },
      { id: 'faccoes', label: 'Facções', total: book?.factions.length ?? 0 },
    ] as const;
  });

  protected readonly npcs = computed(() =>
    bookFilter(this.store.book()?.npcs ?? [], this.query(), { onlyDown: this.onlyDown() }),
  );
  protected readonly locations = computed(() =>
    bookFilter(this.store.book()?.locations ?? [], this.query()),
  );
  protected readonly factions = computed(() =>
    bookFilter(this.store.book()?.factions ?? [], this.query()),
  );

  /** Quantos resultados a parte aberta tem, dito em palavras (anunciado quando a busca ou o filtro muda). */
  protected readonly count = computed(() => {
    const [n, noun] = {
      npcs: [this.npcs().length, ['NPC', 'NPCs']],
      locais: [this.locations().length, ['local', 'locais']],
      faccoes: [this.factions().length, ['facção', 'facções']],
    }[this.part()] as [number, [string, string]];
    return `${n} ${noun[n === 1 ? 0 : 1]}`;
  });

  /** Por que a lista de NPCs ficou vazia, ou `''` se há o que mostrar ou a campanha não tem NPCs. */
  protected readonly npcsEmpty = computed(() => {
    if (this.npcs().length > 0 || (this.store.book()?.npcs.length ?? 0) === 0) {
      return '';
    }
    return this.query().trim() === '' && this.onlyDown()
      ? 'Nenhum NPC caído. Desligue o filtro para ver todos.'
      : 'Nenhum NPC corresponde à busca. Apague a busca ou desligue o filtro para ver todos.';
  });
}
