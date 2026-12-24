import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { byPlace, entriesOf, searchCampaign, type ItemEntry } from '@shared/game/campaign-index';
import type { ItemKind } from '@shared/game/references';
import { DvButton } from '@shared/ui/button/button';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { DvTooltip } from '@shared/ui/tooltip/tooltip';
import { DvIcon } from '@shared/ui/icon/icon';
import { EditorDesk } from '../../editor-desk';
import { SECTIONS, sectionOfKind, type EditorSection } from '../../editor-sections';
import { EditorStore } from '../../editor.store';

/** Um grupo do índice como a tela o desenha; `parts` tem mais de um pedaço só com os NPCs por local. */
interface IndexGroup {
  section: EditorSection;
  total: number;
  open: boolean;
  full: boolean;
  parts: { title: string; items: ItemEntry[] }[];
}

/** A partir de quantos NPCs vale oferecer agrupá-los por local. */
const MANY_NPCS = 6;

/**
 * O índice do editor: a campanha inteira em grupos que recolhem, com a contagem e o "+" de cada um. O título do grupo leva
 * à página dele, a seta o recolhe, e cada item é um link (o aberto leva `aria-current`). O grupo do item aberto abre
 * sozinho a cada item em que se entra. A busca é na campanha toda, Mundo e Lógica: quem procura não precisa saber onde o item mora. Item com erro do
 * servidor leva um ícone e o texto para o leitor de tela.
 *
 * Teclado: tudo é link ou botão, na ordem em que se lê. Sem movimento. Em tela estreita ocupa a coluna inteira.
 */
@Component({
  selector: 'dv-editor-index',
  imports: [DvTooltip, DvButton, DvField, DvIcon, DvInput, RouterLink],
  templateUrl: './editor-index.html',
  styleUrl: './editor-index.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EditorIndex {
  protected readonly desk = inject(EditorDesk);
  protected readonly store = inject(EditorStore);
  protected readonly fieldValue = fieldValue;
  protected readonly query = signal('');
  protected readonly searching = computed(() => this.query().trim() !== '');
  protected readonly grouped = signal(false);
  protected readonly manyNpcs = computed(
    () => (this.store.campaign()?.npcs.length ?? 0) >= MANY_NPCS,
  );
  /** O que a pessoa abriu (`true`) ou recolheu (`false`) à mão; sem escolha, só o grupo do item aberto fica aberto. */
  private readonly chosen = signal<ReadonlyMap<ItemKind, boolean>>(new Map());

  constructor() {
    // Entrar num item abre o grupo dele, mesmo recolhido antes: o item aberto está sempre à vista no índice.
    effect(() => {
      this.desk.visit();
      const kind = untracked(() => this.desk.section()?.kind);
      if (kind !== undefined) {
        untracked(() => this.reopen(kind));
      }
    });
  }

  protected readonly groups = computed<IndexGroup[]>(() => {
    const campaign = this.store.campaign();
    if (campaign === null) {
      return [];
    }
    if (this.searching()) {
      return searchCampaign(campaign, this.query()).map((found) => ({
        section: sectionOfKind(found.kind),
        total: found.items.length,
        open: true,
        full: false,
        parts: [{ title: '', items: found.items }],
      }));
    }
    return SECTIONS.filter((s) => s.part === this.desk.part()).map((section) => {
      const items = entriesOf(campaign, section.kind);
      const natural = this.desk.section()?.kind === section.kind;
      const places = section.kind === 'npc' && this.grouped() && this.manyNpcs();
      return {
        section,
        total: items.length,
        open: this.chosen().get(section.kind) ?? natural,
        full: section.max !== undefined && items.length >= section.max,
        parts: places ? byPlace(campaign) : [{ title: '', items }],
      };
    });
  });

  /** Os itens com erro, como `tipo:id` (o servidor diz o item) ou `caminho/posição` (o campo do erro). */
  private readonly broken = computed(
    () =>
      new Set([
        ...this.store.errors().flatMap((e) => e.about.map((item) => `${item.kind}:${item.id}`)),
        ...this.store.errorLines().map((line) => line.section.join('/')),
      ]),
  );

  protected isBroken(item: ItemEntry): boolean {
    const broken = this.broken();
    return (
      broken.has(`${item.kind}:${item.id}`) ||
      broken.has(`${sectionOfKind(item.kind).path}/${item.position}`)
    );
  }

  protected isOpen(item: ItemEntry): boolean {
    return this.desk.section()?.kind === item.kind && this.desk.position() === item.position;
  }

  /** Esquece que o grupo foi recolhido à mão (o que foi aberto à mão continua aberto ao sair dele). */
  private reopen(kind: ItemKind): void {
    if (this.chosen().get(kind) === false) {
      this.chosen.update((map) => new Map([...map].filter(([other]) => other !== kind)));
    }
  }

  protected choose(kind: ItemKind, open: boolean): void {
    this.chosen.update((map) => new Map(map).set(kind, open));
  }
}
