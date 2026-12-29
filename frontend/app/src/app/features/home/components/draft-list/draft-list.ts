import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import type { DraftSummary } from '@contract/api_responses';
import { ApiClient } from '@core/api/api-client';
import { ApiFailure, messageOf } from '@core/api/api-failure';
import { NEW_CAMPAIGN } from '@core/catalog/created-campaign';
import { clockOf } from '@shared/game/when';
import { HomeStore } from '../../home.store';
import { DvBadge } from '@shared/ui/badge/badge';
import { DvButton } from '@shared/ui/button/button';
import { ConfirmSheet } from '@shared/ui/confirm/confirm-sheet';
import { focusElement } from '@shared/ui/focus';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvNotice } from '@shared/ui/notice/notice';
import { DvRecord } from '@shared/ui/record/record';
import { Sheet } from '@shared/ui/sheet/sheet';
import { DvState } from '@shared/ui/state/state';
import { Toasts } from '@shared/ui/toast/toasts';

/** Quantos rascunhos aparecem antes de "Mostrar os outros": as campanhas não podem descer para longe. */
const MAX_SHOWN = 3;

/** O que houve com a campanha do rascunho e muda o que acontece ao continuar. */
const NOTES: Record<DraftSummary['state'], string> = {
  ready: '',
  overtaken: 'A campanha foi finalizada de novo depois deste rascunho.',
  locked: 'A campanha tem mesas: o rascunho continua numa cópia.',
  missing: 'A campanha não está mais aqui: o rascunho continua como uma nova.',
};

/**
 * Os rascunhos de campanha na tela inicial, o mais recente primeiro: continuar, que abre direto no editor, ou apagar, que pede
 * confirmação (um diálogo em tela larga, uma folha que sobe do pé no celular). Aparecem três, e os outros sob demanda.
 *
 * Sem rascunhos não ocupa lugar nenhum; quem os lê é o `HomeStore`, antes de a tela aparecer. Falha ao ler: a mensagem e "Tentar de novo". Só faz sentido onde o
 * editor atende. O foco, depois de apagar ou de mostrar todos, vai ao título da lista (ou ao da página, se ela acabou).
 */
@Component({
  selector: 'dv-draft-list',
  imports: [DvBadge, DvButton, DvIcon, DvNotice, DvRecord, DvState, RouterLink],
  templateUrl: './draft-list.html',
  styleUrl: './draft-list.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DraftList {
  private readonly api = inject(ApiClient);
  private readonly sheet = inject(Sheet);
  private readonly toasts = inject(Toasts);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly store = inject(HomeStore);
  protected readonly drafts = this.store.drafts;
  protected readonly eraseError = signal('');
  private readonly all = signal(false);
  protected readonly shown = computed(() =>
    this.all() ? this.drafts() : this.drafts().slice(0, MAX_SHOWN),
  );
  protected readonly hidden = computed(() => this.drafts().length - this.shown().length);
  protected readonly NOTES = NOTES;

  /** O botão some ao tocar, dando certo ou não: o foco vai ao título que ficou. */
  protected async retry(): Promise<void> {
    await this.store.loadDrafts();
    this.focusTitle();
  }

  protected when(seconds: number): string {
    return clockOf(seconds * 1000, Date.now());
  }

  /** O rascunho já não é o da própria campanha: abre como uma campanha nova, pelo id dele. */
  protected opensAsNew(draft: DraftSummary): boolean {
    return draft.campaign_id === null || draft.state === 'locked' || draft.state === 'missing';
  }

  protected linkOf(draft: DraftSummary): string[] {
    const id = this.opensAsNew(draft) ? NEW_CAMPAIGN : (draft.campaign_id ?? NEW_CAMPAIGN);
    return ['/c', id, 'roteiro'];
  }

  protected showAll(): void {
    this.all.set(true);
    this.focusTitle();
  }

  protected async erase(draft: DraftSummary): Promise<void> {
    const name = draft.title || 'Campanha sem título';
    const sure = await this.sheet.open<boolean>(ConfirmSheet, {
      label: 'Apagar rascunho',
      data: {
        title: 'Apagar rascunho?',
        text:
          draft.campaign_id === null || draft.state === 'missing'
            ? `“${name}” ainda não foi finalizada: apagar o rascunho apaga a campanha inteira, e não há como desfazer.`
            : `O que você mudou em “${name}” se perde, e não há como desfazer. A campanha finalizada continua como está.`,
        action: 'Apagar',
      },
    });
    if (sure !== true) {
      return;
    }
    this.eraseError.set('');
    try {
      await firstValueFrom(this.api.editorDeleteDraft(draft.id));
    } catch (error) {
      if (!(error instanceof ApiFailure && error.code === 'draft_not_found')) {
        this.eraseError.set(messageOf(error));
        return;
      }
      // Já não existia (outra aba o apagou): o resultado é o que se pediu.
    }
    this.store.dropDraft(draft.id);
    this.toasts.show({ message: 'Rascunho apagado.' });
    this.focusTitle();
  }

  private focusTitle(): void {
    afterNextRender(
      () => {
        const title =
          this.host.nativeElement.querySelector<HTMLElement>('#rascunhos-titulo') ??
          this.host.nativeElement.ownerDocument.querySelector<HTMLElement>('h1');
        if (title) {
          focusElement(title);
        }
      },
      { injector: this.injector },
    );
  }
}
