import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { type BookNpc, bookFilter } from '@shared/game/book';
import { DvBadge } from '@shared/ui/badge/badge';
import { DvButton } from '@shared/ui/button/button';
import { DvDisclosure } from '@shared/ui/disclosure/disclosure';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { DvPips } from '@shared/ui/pips/pips';
import { NpcConversation } from '../components/npc-conversation/npc-conversation';
import { TableStore } from '../table.store';

type Part = 'npcs' | 'locais' | 'faccoes' | 'fatos' | 'marcos' | 'cronica';

const NOUNS: Record<Part, [string, string]> = {
  npcs: ['NPC', 'NPCs'],
  locais: ['local', 'locais'],
  faccoes: ['facção', 'facções'],
  fatos: ['fato', 'fatos'],
  marcos: ['marco', 'marcos'],
  cronica: ['página', 'páginas'],
};

/**
 * O Livro: onde se consulta o mundo da campanha, sem sair da mesa. O anfitrião lê a campanha toda (NPCs com vida,
 * disposição, facção e notas privadas; locais com o atual marcado; facções com metas e notas) e o jogador, o que o
 * grupo já conheceu (NPCs, locais, fatos e marcos). Os dois leem também a crônica (a história do mundo, páginas públicas). Uma parte de cada vez, com busca por nome e descrição e, para o
 * anfitrião, o filtro de NPCs caídos (a busca e o filtro valem para todas as partes e ficam ao trocar de uma para
 * outra). Em cada NPC, o histórico de conversa do grupo com ele (`dv-npc-conversation`, lido ao abrir). Só leitura. Estados: sem nada, nenhum resultado e nenhum NPC caído; a contagem do resultado é anunciada
 * (`role="status"`). Teclado: as partes e o filtro são botões com `aria-pressed`, e a busca é um campo `search`
 * com rótulo. Mora no painel do anfitrião e, para o jogador, em `BookAside`.
 */
@Component({
  selector: 'dv-book-panel',
  imports: [DvBadge, DvButton, DvDisclosure, DvField, DvInput, DvPips, NpcConversation],
  templateUrl: './book-panel.html',
  styleUrls: ['./host-lists.css', './book-panel.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BookPanel {
  protected readonly store = inject(TableStore);
  protected readonly fieldValue = fieldValue;
  /** Mostra o título "Livro" (o painel do jogador já tem o seu no cabeçalho da barra). */
  readonly heading = input(true);
  protected readonly part = signal<Part>('npcs');
  protected readonly query = signal('');
  protected readonly onlyDown = signal(false);
  protected readonly onlyHostile = signal(false);

  /** As partes que este papel tem, com o total de cada uma. */
  protected readonly parts = computed(() => {
    const book = this.store.book();
    if (book === null) {
      return [];
    }
    const all: { id: Part; label: string; total: number | null }[] = [
      { id: 'npcs', label: 'NPCs', total: book.npcs.length },
      { id: 'locais', label: 'Locais', total: book.locations.length },
      { id: 'faccoes', label: 'Facções', total: book.factions?.length ?? null },
      { id: 'fatos', label: 'Fatos', total: book.facts?.length ?? null },
      { id: 'marcos', label: 'Marcos', total: book.beats?.length ?? null },
      { id: 'cronica', label: 'Crônica', total: book.lore.length },
    ];
    return all.filter((item) => item.total !== null);
  });

  protected readonly npcs = computed(() =>
    bookFilter(this.store.book()?.npcs ?? [], this.query(), {
      onlyDown: this.onlyDown(),
      onlyHostile: this.onlyHostile(),
    }),
  );
  /** O filtro "Hostis" só existe quando o limiar do sistema chegou: sem ele ninguém é dito hostil. */
  protected readonly canFilterHostile = computed(
    () => this.store.book()?.npcs.some((n) => n.hostile !== null) ?? false,
  );
  protected readonly locations = computed(() =>
    bookFilter(this.store.book()?.locations ?? [], this.query()),
  );
  protected readonly factions = computed(() =>
    bookFilter(this.store.book()?.factions ?? [], this.query()),
  );
  protected readonly facts = computed(() =>
    bookFilter(this.store.book()?.facts ?? [], this.query()),
  );
  protected readonly beats = computed(() =>
    bookFilter(this.store.book()?.beats ?? [], this.query()),
  );
  protected readonly lore = computed(() => bookFilter(this.store.book()?.lore ?? [], this.query()));

  /** Quantos resultados a parte aberta tem, dito em palavras (anunciado quando a busca ou o filtro muda). */
  protected readonly count = computed(() => {
    const part = this.part();
    const n = {
      npcs: this.npcs(),
      locais: this.locations(),
      faccoes: this.factions(),
      fatos: this.facts(),
      marcos: this.beats(),
      cronica: this.lore(),
    }[part].length;
    return `${n} ${NOUNS[part][n === 1 ? 0 : 1]}`;
  });

  /** Por que a lista de NPCs ficou vazia, ou `''` se há o que mostrar ou o Livro não tem NPCs. */
  protected readonly npcsEmpty = computed(() => {
    if (this.npcs().length > 0 || (this.store.book()?.npcs.length ?? 0) === 0) {
      return '';
    }
    const filters = [this.onlyDown() ? 'caído' : '', this.onlyHostile() ? 'hostil' : ''].filter(
      (f) => f !== '',
    );
    return this.query().trim() === '' && filters.length > 0
      ? `Nenhum NPC ${filters.join(' e ')}. Desligue ${filters.length === 1 ? 'o filtro' : 'os filtros'} para ver todos.`
      : `Nenhum NPC corresponde à busca. Apague a busca${this.store.book()?.audience === 'host' ? ' ou desligue o filtro' : ''} para ver todos.`;
  });

  /** `Esc` num campo com texto só apaga a busca; sem texto, segue para quem fecha o painel. */
  protected clearQuery(event: Event): void {
    if (this.query() === '') {
      return;
    }
    event.preventDefault();
    this.query.set('');
  }

  /** A linha de apoio de um NPC: onde está, a disposição e a facção, só do que a visão traz. */
  protected npcNote(npc: BookNpc): string {
    return [
      npc.location,
      npc.disposition === null ? null : `disposição ${npc.disposition}`,
      npc.faction,
    ]
      .filter((part): part is string => part !== null)
      .join(' · ');
  }
}
