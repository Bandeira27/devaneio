import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { entriesOf } from '@shared/game/campaign-index';
import type { Campaign } from '@contract/api_responses';
import type { ItemKind } from '@shared/game/references';
import { DvButton } from '@shared/ui/button/button';
import { focusElement } from '@shared/ui/focus';
import { DvIcon } from '@shared/ui/icon/icon';
import { ItemLinks } from '../../components/item-links/item-links';
import { EditorDesk, type FocusTarget } from '../../editor-desk';
import { sectionOfKind } from '../../editor-sections';
import { EditorStore } from '../../editor.store';
import { ActionForm } from '../../items/action-form';
import { BeatForm } from '../../items/beat-form';
import { CampaignForm } from '../../items/campaign-form';
import { FactForm } from '../../items/fact-form';
import { FactionForm } from '../../items/faction-form';
import { LocationForm } from '../../items/location-form';
import { LoreForm } from '../../items/lore-form';
import { NpcForm } from '../../items/npc-form';
import { ResourceForm } from '../../items/resource-form';
import { SheetForm } from '../../items/sheet-form';
import { RuleTrial } from '../../components/rule-trial/rule-trial';
import { ResourceUse } from '../../components/resource-use/resource-use';
import { DvSheetFields } from '@shared/ui/sheet-fields/sheet-fields';
import { RuleForm } from '../../items/rule-form';
import { removalText } from '../../items/removal-text';

/** Onde está cada alvo de foco dentro da página. */
const FOCUS: Record<FocusTarget, string> = {
  name: 'dv-name-field input, dv-name-field textarea',
  title: 'h2',
  up: '[data-act="up"]',
  down: '[data-act="down"]',
};

/**
 * O item aberto no editor (`roteiro/npcs/2`, ou `roteiro` para a própria campanha): a ficha, subir, descer e remover, e,
 * ao lado, o que se liga a ele no Mundo (numa regra, embaixo, o teste dela), o que um recurso faz ou como o jogador vê um campo da ficha. Uma posição que não existe diz isso e leva ao grupo. Numa campanha só para ler, os campos
 * ficam desabilitados e as ligações continuam navegáveis.
 *
 * Foco: atende o pedido do `EditorDesk` (o nome do item recém-criado, já selecionado; o botão que moveu; o título depois
 * de remover ou desfazer).
 */
@Component({
  selector: 'dv-item-page',
  imports: [
    ActionForm,
    BeatForm,
    CampaignForm,
    DvButton,
    DvIcon,
    FactForm,
    FactionForm,
    ItemLinks,
    LocationForm,
    LoreForm,
    NpcForm,
    RouterLink,
    ResourceForm,
    ResourceUse,
    RuleForm,
    RuleTrial,
    SheetForm,
    DvSheetFields,
  ],
  templateUrl: './item-page.html',
  styleUrl: './item-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ItemPage {
  /** O tipo de item, dito pela rota; sem ele, a página é a da campanha. */
  readonly kind = input<ItemKind>();
  /** A posição na lista, do endereço. */
  readonly posicao = input('0');

  protected readonly desk = inject(EditorDesk);
  protected readonly store = inject(EditorStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  protected readonly linksOpen = signal(true);
  protected readonly section = computed(() => {
    const kind = this.kind();
    return kind === undefined ? null : sectionOfKind(kind);
  });
  private readonly entries = computed(() => {
    const kind = this.kind();
    const campaign = this.store.campaign();
    return kind === undefined || campaign === null ? [] : entriesOf(campaign, kind);
  });
  protected readonly item = computed(() => this.entries()[Number(this.posicao())] ?? null);
  protected readonly last = computed(() => this.entries().length - 1);
  protected readonly resource = computed(() =>
    this.kind() === 'resource'
      ? this.store.campaign()?.resources[Number(this.posicao())]
      : undefined,
  );
  protected readonly rule = computed(() =>
    this.kind() === 'rule' ? this.store.campaign()?.rules[Number(this.posicao())] : undefined,
  );
  protected readonly field = computed(() =>
    this.kind() === 'sheet' ? this.store.campaign()?.sheet[Number(this.posicao())] : undefined,
  );
  /** O texto de um fato é longo demais para título: a ficha dele começa pelo próprio texto. */
  protected readonly title = computed(() =>
    this.kind() === 'fact' ? 'Fato' : (this.item()?.label ?? ''),
  );

  constructor() {
    effect(() => {
      const request = this.desk.focus();
      const item = this.item();
      if (request !== null && request.kind === item?.kind && request.position === item.position) {
        untracked(() => this.desk.focus.set(null));
        afterNextRender(() => this.focusOn(request.target), { injector: this.injector });
      }
    });
  }

  private focusOn(target: FocusTarget): void {
    const element = this.host.nativeElement.querySelector<HTMLElement>(FOCUS[target]);
    if (element === null) {
      return;
    }
    if (target === 'title') {
      focusElement(element);
      return;
    }
    element.focus();
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      element.select(); // digitar troca o nome provisório
    }
  }

  protected move(delta: -1 | 1): void {
    const item = this.item();
    if (item) {
      this.desk.move(item.kind, item.position, delta);
    }
  }

  protected remove(): void {
    const item = this.item();
    if (item) {
      this.desk.remove(
        item.kind,
        item.position,
        item.id,
        removalText(item, this.store.campaign() as Campaign),
      );
    }
  }
}
