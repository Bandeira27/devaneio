import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  Injector,
  afterNextRender,
  DestroyRef,
  OnInit,
  effect,
  inject,
  linkedSignal,
  input,
  signal,
} from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { DvBadge } from '@shared/ui/badge/badge';
import { DvButton } from '@shared/ui/button/button';
import { DvNotice } from '@shared/ui/notice/notice';
import { DvTabs } from '@shared/ui/tabs/tabs';
import { DvState } from '@shared/ui/state/state';
import { focusElement } from '@shared/ui/focus';
import { DraftText } from '../../components/draft-text/draft-text';
import { MapPlaces } from '../../components/editor-map/map-places';
import { EditorMap } from '../../components/editor-map/editor-map';
import { EditorIndex } from '../../components/editor-index/editor-index';
import { EditorDesk } from '../../editor-desk';
import { EditorDraft } from '../../editor-draft';
import { EditorSave } from '../../editor-save';
import { EditorStore } from '../../editor.store';
import { NEW_CAMPAIGN } from '@core/catalog/created-campaign';
import { EditorTables } from '../../editor-tables';
import { DvIcon } from '../../../../shared/ui/icon/icon';

/** De onde sai o motivo de gravar estar bloqueado, e se há algo em andamento. */
interface ReasonSource {
  text: string;
  busy: boolean;
  visible: boolean;
}

/** Quanto a conferência espera (ms) antes de dizer "Conferindo…". */
const SLOW_CHECK_MS = 300;

/**
 * O editor de uma campanha: no topo, preso, o título, a situação (o servidor confere a cada edição, e os erros e avisos
 * vêm em português), a prévia e gravar; embaixo, as abas Mundo e Lógica, o índice e a página do que está aberto. Gravar
 * fica bloqueado com o motivo enquanto houver erro; uma campanha que já tem mesa só se edita como cópia. Tem o próprio
 * `EditorStore`, que as páginas filhas injetam; o que está aberto é do `EditorDesk`, e as mesas que travam a campanha,
 * do `EditorTables`.
 *
 * Em tela estreita mostra uma coluna por vez (o índice ou o item; no mapa, ele em cima e a ficha embaixo), e a situação e gravar ficam presos no pé.
 */
@Component({
  selector: 'dv-editor-page',
  imports: [
    DvIcon,
    RouterLink,
    RouterOutlet,
    DraftText,
    DvBadge,
    DvButton,
    DvNotice,
    DvState,
    DvTabs,
    EditorIndex,
    EditorMap,
  ],
  providers: [EditorStore, EditorTables, EditorSave, EditorDraft, EditorDesk, MapPlaces],
  templateUrl: './edit-page.html',
  styleUrl: './edit-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(window:beforeunload)': 'warnBeforeUnload($event)',
    '(change)': 'store.checkNow()',
    '(click)': 'store.checkNow()',
  },
})
export class EditorPage implements OnInit {
  /** O id da rota: o de uma campanha da pasta, ou `nova`. */
  readonly campaignId = input.required<string>();
  /** Com `nova`: o id da campanha de que esta é uma cópia. */
  readonly copia = input('');

  protected readonly store = inject(EditorStore);
  protected readonly desk = inject(EditorDesk);
  protected readonly parts = [
    { id: 'mundo', label: 'Mundo' },
    { id: 'logica', label: 'Lógica' },
  ];
  protected readonly tables = inject(EditorTables);
  protected readonly draft = inject(EditorDraft);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private lastMode: 'form' | 'text' = 'form';
  /**
   * O servidor está demorando a conferir (passou de `SLOW_CHECK_MS`): só então aparece "Conferindo…". Uma conferência rápida não
   * troca o selo de "Sem erros" por outro e de volta a cada pausa na digitação; o último resultado fica à vista.
   */
  protected readonly checkingSlowly = signal(false);
  private slowTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    effect(() => {
      const validating = this.store.validating() && !this.store.waiting();
      clearTimeout(this.slowTimer);
      if (validating) {
        this.slowTimer = setTimeout(() => this.checkingSlowly.set(true), SLOW_CHECK_MS);
      } else {
        this.checkingSlowly.set(false);
      }
    });
    // Voltar da tela do texto ao roteiro: o foco vai ao cartão "Começar de um texto" (o botão que se usou), ou ao título
    // se um rascunho acabou de abrir.
    effect(() => {
      const mode = this.draft.mode();
      const opened = this.draft.fromDraft();
      const before = this.lastMode;
      this.lastMode = mode;
      if (before === 'text' && mode === 'form') {
        afterNextRender(
          () => {
            const root = this.host.nativeElement;
            const target = opened
              ? root.querySelector<HTMLElement>('h1')
              : root.querySelector<HTMLElement>('[data-draft-start]');
            if (target) {
              focusElement(target);
            }
          },
          { injector: this.injector },
        );
      }
    });
    effect(() => {
      this.desk.visit();
      this.desk.shown();
      afterNextRender(() => this.showBesideMap(), { injector: this.injector });
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(this.slowTimer));
  }

  /**
   * No mapa, põe à vista o começo da ficha que acabou de abrir, e só se ele não está: ao lado do mapa, quando a página tinha
   * descido numa ficha longa; embaixo dele, em tela estreita, quando ela começa da metade da janela para baixo.
   */
  private showBesideMap(): void {
    const root = this.host.nativeElement;
    const map = root.querySelector<HTMLElement>('.cols__map');
    const open = root.querySelector<HTMLElement>('.cols--map .cols__open');
    if (map === null || open === null) {
      return;
    }
    const { top } = open.getBoundingClientRect();
    if (top >= map.getBoundingClientRect().bottom) {
      if (top > window.innerHeight / 2 || top < 0) {
        open.scrollIntoView({ block: 'start' });
      }
      return;
    }
    const stuck = parseFloat(getComputedStyle(map).top) || 0; // onde o mapa se prende: a ficha começa na mesma altura
    if (top < stuck) {
      window.scrollBy({ top: top - stuck });
    }
  }

  ngOnInit(): void {
    void this.store.load(this.campaignId(), this.copia());
    if (this.campaignId() === NEW_CAMPAIGN && !this.copia()) {
      void this.draft.load(); // só numa campanha nova em branco se oferece "Começar de um texto"
    }
  }

  /**
   * O motivo de gravar estar bloqueado já está à vista de outro jeito (o selo, ou nada a gravar)? Então ele fica só para o
   * leitor de tela, ligado ao botão.
   */
  protected readonly reasonObvious = computed(
    () => !this.store.isNew() && this.store.errors().length === 0 && this.store.checkError() === '',
  );

  /**
   * O motivo como a tela o mostra. Enquanto confere ou grava, a linha à vista fica como estava (com o texto de antes, ou
   * sem linha nenhuma): se ela entrasse e saísse a cada mudança, a página inteira pularia. O leitor de tela segue ouvindo.
   */
  protected readonly reason = linkedSignal<ReasonSource, { text: string; visible: boolean }>({
    source: () => ({
      text: this.store.saveBlock(),
      busy: this.store.validating() || this.store.saving(),
      visible: !this.reasonObvious(),
    }),
    computation: ({ text, busy, visible }, before) => {
      if (busy) {
        return before?.value.visible ? before.value : { text, visible: false };
      }
      return { text, visible: visible && text !== '' };
    },
  });

  /** A frase da faixa "Só leitura": quantas mesas usam a campanha (ou só o fato, se a lista não veio). */
  protected readonly lockedText = computed(() => {
    const count = this.tables.list().length;
    if (count === 0) {
      return 'Esta campanha tem mesas e não pode ser regravada.';
    }
    const who = count === 1 ? '1 mesa usa' : `${count} mesas usam`;
    return `${who} esta campanha, por isso ela não pode ser regravada.`;
  });

  /** O rótulo do link para a página Mesas, com a contagem. */
  protected readonly tablesLink = computed(() => {
    const count = this.tables.list().length;
    return count === 0 ? 'Ver as mesas' : count === 1 ? 'Ver a mesa' : `Ver as ${count} mesas`;
  });

  /** Editar uma cópia: o botão some junto com a faixa, então o foco vai ao título da tela (que agora diz que é uma cópia). */
  protected async copy(): Promise<void> {
    if (await this.store.startCopy()) {
      const heading = this.host.nativeElement.querySelector('h1');
      if (heading) {
        focusElement(heading);
      }
    }
  }

  /** Fechar ou recarregar a aba com alterações não gravadas pede confirmação ao navegador. */
  protected warnBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.store.dirty()) {
      event.preventDefault();
    }
  }

  /** Para o guarda de saída da rota: pergunta antes de descartar alterações. */
  canLeave(): Promise<boolean> {
    return this.store.canLeave();
  }
}
