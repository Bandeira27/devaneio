import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterRenderEffect,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { DvButton } from '@shared/ui/button/button';
import { focusElement } from '@shared/ui/focus';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvNotice } from '@shared/ui/notice/notice';
import { Toasts } from '@shared/ui/toast/toasts';
import { EditorStore } from '../../../features/editor/editor.store';
import { EditorPage } from '../../../features/editor/pages/edit-page/edit-page';
import { DemoSaveActions, type SaveBlocks, type SaveChoice } from './save-actions';

/** Quanto se espera (ms) sem mudanças antes de o rascunho se salvar sozinho. */
const PAUSE_MS = 2000;

/** Como a story abre. */
export interface DraftSetup {
  /** O servidor não consegue salvar o rascunho. */
  fails?: boolean;
  /** O editor abre num rascunho de ontem, em vez da campanha finalizada. */
  resumed?: boolean;
}

/**
 * Protótipo (#199) do rascunho no editor. O editor é o de verdade; no topo dele, os botões e o selo de situação dão lugar aos
 * do protótipo (`DemoSaveActions`), e embaixo do título entra "Rascunho salvo às…". Quem tem rascunho o reabre direto, sem
 * pergunta. O rascunho também se salva sozinho depois de uma pausa, para um navegador que fecha não levar o trabalho. Nada é
 * gravado: o rascunho é só um relógio.
 */
@Component({
  selector: 'dv-demo-draft-page',
  imports: [DemoSaveActions, DvButton, DvIcon, DvNotice, EditorPage],
  templateUrl: './draft-page.html',
  styleUrl: './draft-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DemoDraftPage {
  readonly campaignId = input.required<string>();
  readonly setup = input<DraftSetup>({});
  /** O título do rascunho escolhido na lista, do endereço: todos abrem a mesma campanha de exemplo. */
  readonly rascunho = input('', { transform: (title: string | undefined) => title ?? '' });

  private readonly toasts = inject(Toasts);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly store = viewChild(EditorPage, { read: EditorStore });
  private readonly line = viewChild<ElementRef<HTMLElement>>('line');
  private readonly actions = viewChild(DemoSaveActions, { read: ElementRef<HTMLElement> });
  private readonly warning = viewChild('warning', { read: ElementRef<HTMLElement> });

  /** Falta pôr no editor o que o rascunho trazia. */
  private readonly pending = linkedSignal(
    () => this.rascunho() !== '' || (this.setup().resumed ?? false),
  );
  private readonly fails = linkedSignal(() => this.setup().fails ?? false);
  protected readonly state = signal<'none' | 'waiting' | 'saving' | 'saved'>('none');
  /** A última tentativa falhou: o aviso fica até uma dar certo, ou até não haver mais nada a salvar. */
  protected readonly failed = signal(false);
  private readonly savedAt = signal('ontem, às 22:14');
  protected readonly text = computed(() => {
    switch (this.state()) {
      case 'saving':
        return 'Salvando rascunho…';
      case 'saved':
        return `Rascunho salvo ${this.savedAt()}`;
      default:
        return '';
    }
  });
  protected readonly dirty = computed(() => {
    const store = this.store();
    return store !== undefined && store.campaign() !== null && store.dirty();
  });
  protected readonly blocks = computed<SaveBlocks>(() => ({
    draft: this.dirty() ? '' : 'Não há nada novo para salvar.',
    finish: this.store()?.saveBlock() ?? '',
  }));
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    effect(() => {
      const store = this.store();
      store?.campaign();
      const dirty = this.dirty();
      untracked(() => {
        clearTimeout(this.timer);
        if (store?.campaign() && this.pending()) {
          this.pending.set(false);
          this.write(store);
          this.state.set('saved');
        } else if (!dirty) {
          this.state.set('none');
          this.failed.set(false);
        } else if (!this.resuming()) {
          this.state.set('waiting');
          this.timer = setTimeout(() => this.save(), PAUSE_MS);
        }
      });
    });
    // Os pedaços do protótipo moram dentro do editor de verdade, no lugar dos dele.
    afterRenderEffect(() => {
      this.store()?.state();
      const root = this.host.nativeElement;
      const header = root.querySelector<HTMLElement>('header:has(h1)');
      const line = this.line()?.nativeElement;
      const actions = this.actions()?.nativeElement;
      const warning = this.warning()?.nativeElement;
      if (!header) {
        return;
      }
      if (line) {
        header.querySelector('h1')?.after(line);
      }
      if (actions) {
        const bar = header.lastElementChild;
        for (const own of [
          bar?.querySelector('[aria-live]'),
          bar?.querySelector(':scope > button'),
        ]) {
          (own as HTMLElement | null | undefined)?.style.setProperty('display', 'none');
        }
        bar?.append(actions);
      }
      if (warning) {
        header.after(warning);
      }
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  /** A mudança que acabou de entrar é a do próprio rascunho reaberto: já está salva. */
  private resumedText = '';
  private resuming(): boolean {
    const same = JSON.stringify(this.store()?.campaign()) === this.resumedText;
    if (!same) {
      this.resumedText = '';
    }
    return same;
  }

  private write(store: EditorStore): void {
    if (this.rascunho() !== '') {
      store.update((campaign) => ({ ...campaign, title: this.rascunho() }));
    }
    const first = store.campaign()?.locations[0];
    if (first) {
      const more = 'Hoje, pela primeira vez em anos, o sino da igreja tocou sozinho.';
      store.replaceIn('locations', 0, {
        ...first,
        description: `${first.description} ${more}`.trim(),
      });
      this.resumedText = JSON.stringify(store.campaign());
    }
  }

  private save(said = false): void {
    clearTimeout(this.timer);
    this.state.set('saving');
    this.timer = setTimeout(() => {
      if (this.fails()) {
        this.failed.set(true);
        this.state.set('waiting');
        return;
      }
      const now = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      this.savedAt.set(`às ${now}`);
      this.state.set('saved');
      this.failed.set(false);
      if (said) {
        this.toasts.show({ message: 'Rascunho salvo.' });
      }
    }, 500);
  }

  protected async pick(choice: SaveChoice): Promise<void> {
    if (choice === 'draft') {
      this.save(true);
      return;
    }
    const store = this.store();
    await store?.save();
    if (store?.saveError() === '') {
      this.toasts.show({ message: 'Campanha finalizada.' });
    }
  }

  protected retry(): void {
    this.fails.set(false);
    this.save(true);
    const title = this.host.nativeElement.querySelector<HTMLElement>('h1');
    if (title) {
      focusElement(title);
    }
  }
}
