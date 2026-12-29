import {
  DestroyRef,
  Injectable,
  InjectionToken,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { Campaign, DraftSummary } from '@contract/api_responses';
import { ApiClient } from '@core/api/api-client';
import { ApiFailure, messageOf } from '@core/api/api-failure';
import { DraftCatalog } from '@core/catalog/draft-catalog';
import { ConfirmSheet } from '@shared/ui/confirm/confirm-sheet';
import { Sheet } from '@shared/ui/sheet/sheet';
import { Toasts } from '@shared/ui/toast/toasts';
import { EditorStore } from './editor.store';

/** Quanto esperar sem mudanças (ms) antes de o rascunho se salvar sozinho. */
export const DRAFT_DELAY = new InjectionToken<number>('DRAFT_DELAY', {
  providedIn: 'root',
  factory: () => 2000,
});

/**
 * Por que o rascunho não está salvo: uma falha, que se tenta de novo (`message` diz qual), ou outra aba, em que se escolhe qual das
 * versões fica (`message` diz por que a escolha não deu certo, se já houve uma).
 */
export interface DraftProblem {
  kind: 'failed' | 'conflict';
  message: string;
}

/** Um id de rascunho novo: 32 hexadecimais. Sem `randomUUID`, que não existe na página aberta pelo endereço da rede (HTTP). */
const newDraftId = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');

/** O servidor tem outra versão do rascunho. */
const CHANGED = ['draft_changed', 'draft_exists'];

const codeOf = (error: unknown): string => (error instanceof ApiFailure ? error.code : '');

/**
 * O rascunho da campanha aberta: salva sozinho depois de uma pausa, ou na hora quando a pessoa pede ou sai da página, e deixa de
 * existir quando ela é finalizada. Vizinho do `EditorStore`, de que lê a campanha; aqui mora só o que está guardado no servidor.
 *
 * Salvar, finalizar e apagar nunca se cruzam: entram numa fila, porque cada um leva a revisão que o anterior devolveu. Quando outra aba
 * salvou no meio, para de salvar sozinho até a pessoa escolher qual das duas versões fica.
 */
@Injectable()
export class EditorAutosave {
  private readonly api = inject(ApiClient);
  private readonly store = inject(EditorStore);
  private readonly sheet = inject(Sheet);
  private readonly toasts = inject(Toasts);
  private readonly catalog = inject(DraftCatalog);
  private readonly delay = inject(DRAFT_DELAY);

  /** O rascunho no servidor, ou `null` se ainda não há. */
  readonly draft = signal<DraftSummary | null>(null);
  readonly saving = signal(false);
  readonly problem = signal<DraftProblem | null>(null);
  /** Finalizar está em curso (inclusive à espera de um salvamento): nada mais se salva até terminar. */
  readonly finishing = signal(false);
  /** A campanha como foi salva por último (o próprio valor: cada edição troca a campanha inteira). */
  private readonly savedAs = signal<Campaign | null>(null);
  /** O que se tentou guardar por último, e o id de um rascunho novo: a resposta pode ter se perdido depois de guardado. */
  private attempt: Campaign | null = null;
  private newId = newDraftId();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private queue: Promise<unknown> = Promise.resolve();

  /** Há algo escrito que o servidor ainda não tem. */
  readonly unsaved = computed(() => this.store.dirty() && this.store.campaign() !== this.savedAs());

  constructor() {
    effect(() => {
      const ready = this.store.state() === 'ready' && !this.finishing();
      const unsaved = this.unsaved();
      const dirty = this.store.dirty();
      this.store.campaign(); // cada edição recomeça a espera
      untracked(() => {
        clearTimeout(this.timer);
        if (!ready) {
          return;
        }
        if (unsaved && this.problem()?.kind !== 'conflict') {
          this.timer = setTimeout(() => void this.save(), this.delay);
        } else if (!dirty && this.problem()?.kind !== 'conflict') {
          void this.enqueue(() => this.drop());
        }
      });
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  /** Passa a cuidar da campanha que acabou de abrir, com o rascunho dela, se há um. */
  start(): void {
    const draft = this.store.openedDraft();
    this.draft.set(draft);
    this.problem.set(null);
    this.attempt = null;
    this.newId = newDraftId();
    // Aberto como cópia, ele já mudou de título e de identificador: ainda há o que salvar.
    this.savedAs.set(draft !== null && !this.store.copying() ? this.store.campaign() : null);
  }

  /** Salva o que há de novo, depois do salvamento em curso; `true` se não sobrou nada por salvar. */
  save(): Promise<boolean> {
    clearTimeout(this.timer);
    return this.enqueue(() => this.write());
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const mine = this.queue.then(work);
    this.queue = mine.catch(() => undefined);
    return mine;
  }

  /** "Salvar rascunho": salva agora e confirma, mesmo que ele já estivesse salvo. */
  async saveNow(): Promise<void> {
    if (await this.save()) {
      this.toasts.show({ message: 'Rascunho salvo.' });
    }
  }

  /**
   * Finaliza a campanha, e o rascunho dela deixa de existir. Se outra aba a finalizou depois, pergunta antes de substituir; se
   * outra aba salvou o rascunho, a pessoa escolhe qual das versões fica.
   */
  async finish(): Promise<void> {
    if (this.finishing()) {
      return;
    }
    clearTimeout(this.timer);
    this.finishing.set(true);
    try {
      await this.enqueue(() => this.close());
    } finally {
      this.finishing.set(false);
    }
  }

  private async close(replaceNewer = false): Promise<void> {
    if (this.attempt !== null) {
      await this.write(); // pode ter sido guardado sem a tela saber: finalizar tem de levar o rascunho junto
      if (this.problem()?.kind === 'conflict') {
        return;
      }
    }
    const draft = this.draft();
    const ref = draft === null ? null : { id: draft.id, revision: draft.revision };
    const outcome = await this.store.save(ref, replaceNewer);
    if (outcome === 'done') {
      this.forget();
      this.toasts.show({ message: 'Campanha finalizada.' });
    } else if (outcome === 'changed') {
      this.problem.set({ kind: 'conflict', message: '' });
    } else if (outcome === 'overtaken') {
      if (await this.confirmReplacing()) {
        await this.close(true);
      }
    } else if (this.store.saveError() === '') {
      // Mudou enquanto esperava um salvamento, e a conferência recomeçou.
      this.store.saveError.set('A campanha mudou enquanto eu finalizava. Finalize de novo.');
    }
  }

  /** Fica com o que está nesta aba: ela passa a ser a versão mais nova do rascunho. */
  async keepMine(): Promise<void> {
    try {
      const drafts = await firstValueFrom(this.api.editorDrafts());
      this.draft.set(this.mine(drafts));
    } catch (error) {
      this.problem.set({ kind: 'conflict', message: messageOf(error) });
      return;
    }
    this.problem.set(null);
    this.savedAs.set(null); // o servidor tem a outra versão, mesmo que esta não tenha mudado
    await this.saveNow();
  }

  /**
   * O id do rascunho que a outra aba salvou, para abri-lo no lugar deste, ou `null` se não há o que abrir. Quando ela já o apagou ou
   * finalizou, o que está escrito aqui é a única versão: continua na tela e é salvo.
   */
  async theirs(): Promise<string | null> {
    let other: DraftSummary | null;
    try {
      other = this.mine(await firstValueFrom(this.api.editorDrafts()));
    } catch (error) {
      this.problem.set({ kind: 'conflict', message: messageOf(error) });
      return null;
    }
    if (other !== null) {
      return other.id;
    }
    this.forget();
    if (await this.save()) {
      this.toasts.show({ message: 'A outra versão não existe mais. A sua foi salva.' });
    }
    return null;
  }

  /** O rascunho que é o desta campanha: o que esta aba conhecia ou, se ele já não existe, o que outra aba começou. */
  private mine(drafts: readonly DraftSummary[]): DraftSummary | null {
    const known = this.draft()?.id ?? this.newId;
    const campaignId = this.store.savedId();
    return (
      drafts.find((draft) => draft.id === known) ??
      drafts.find((draft) => campaignId !== null && draft.campaign_id === campaignId) ??
      null
    );
  }

  /** Pode sair da página? O que falta salvar se salva antes; só pergunta se não deu. */
  async canLeave(): Promise<boolean> {
    if (this.store.navigatingAfterSave || !this.unsaved()) {
      return true;
    }
    if (this.problem()?.kind !== 'conflict' && (await this.save())) {
      return true;
    }
    const leave = await this.sheet.open<boolean>(ConfirmSheet, {
      label: 'Sair sem salvar',
      data: {
        title: 'Sair sem salvar?',
        text: 'Não consegui salvar o rascunho. Se sair agora, o que você escreveu desde o último salvamento se perde.',
        action: 'Sair sem salvar',
        cancel: 'Continuar aqui',
      },
    });
    return leave === true;
  }

  private async write(): Promise<boolean> {
    const campaign = this.store.campaign();
    if (campaign === null || !this.unsaved()) {
      if (this.problem()?.kind === 'failed') {
        this.problem.set(null); // não sobrou nada por salvar
      }
      return true;
    }
    if (this.problem()?.kind === 'conflict') {
      return false;
    }
    this.saving.set(true);
    try {
      this.keep(await this.send(campaign), campaign);
      if (!this.store.dirty()) {
        await this.drop(); // desfeito com o pedido no ar
      }
      return !this.unsaved(); // o que se escreveu durante o envio fica para o próximo
    } catch (error) {
      if (!CHANGED.includes(codeOf(error))) {
        this.attempt = campaign; // pode ter sido guardado, e só a resposta se perdido
        this.problem.set({ kind: 'failed', message: messageOf(error) });
        return false;
      }
      if (await this.recoverLost()) {
        return this.write();
      }
      this.problem.set({ kind: 'conflict', message: '' });
      return false;
    } finally {
      this.saving.set(false);
    }
  }

  private keep(draft: DraftSummary, campaign: Campaign): void {
    this.draft.set(draft);
    this.catalog.put(draft);
    this.savedAs.set(campaign);
    this.attempt = null;
    this.problem.set(null);
  }

  private forget(): void {
    const draft = this.draft();
    if (draft !== null) {
      this.catalog.drop(draft.id);
    }
    this.draft.set(null);
    this.savedAs.set(null);
    this.attempt = null;
    this.newId = newDraftId();
    this.problem.set(null);
  }

  /** O servidor tem justo o que esta aba mandou e deu como perdido? Então não houve outra aba: segue daí. */
  private async recoverLost(): Promise<boolean> {
    const { attempt } = this;
    const id = this.draft()?.id;
    this.attempt = null;
    if (attempt === null || id === undefined) {
      return false;
    }
    try {
      const { draft, campaign } = await firstValueFrom(this.api.editorDraft(id));
      if (JSON.stringify(campaign) !== JSON.stringify(attempt)) {
        return false;
      }
      this.keep(draft, attempt);
      return true;
    } catch {
      return false;
    }
  }

  private async send(campaign: Campaign): Promise<DraftSummary> {
    const draft = this.draft();
    if (draft !== null) {
      try {
        return await firstValueFrom(this.api.editorSaveDraft(draft.id, campaign, draft.revision));
      } catch (error) {
        if (codeOf(error) !== 'draft_not_found') {
          throw error;
        }
        // Outra aba o apagou ou finalizou: o que está escrito aqui continua, num rascunho novo.
        this.draft.set(null);
        this.newId = newDraftId();
      }
    }
    const id = this.store.savedId();
    const from = id === null ? null : { campaign_id: id, base_version: this.store.baseVersion() };
    return firstValueFrom(this.api.editorCreateDraft(this.newId, campaign, from));
  }

  /** A campanha voltou ao que estava finalizado: o rascunho não guarda mais nada, a não ser o que outra aba salvou. */
  private async drop(): Promise<void> {
    const { attempt, newId } = this;
    const draft = this.draft();
    if (this.store.dirty() || this.problem()?.kind === 'conflict') {
      return;
    }
    this.forget();
    const known = draft?.revision ?? 0;
    // O que se tentou por último pode ter sido guardado, uma revisão adiante da que a tela conhece.
    for (const revision of attempt === null ? [known] : [known + 1, known]) {
      if (revision === 0) {
        return;
      }
      try {
        await firstValueFrom(this.api.editorDeleteDraft(draft?.id ?? newId, revision));
        return;
      } catch {
        // Sobra o rascunho na lista: o de outra aba, ou um igual à campanha, que a pessoa pode apagar.
      }
    }
  }

  private async confirmReplacing(): Promise<boolean> {
    const ok = await this.sheet.open<boolean>(ConfirmSheet, {
      label: 'Substituir a campanha',
      data: {
        title: 'Substituir a campanha?',
        text: 'Ela foi finalizada de novo depois que você começou esta edição. Finalizar agora substitui aquela versão, e não há como desfazer.',
        action: 'Substituir',
      },
    });
    return ok === true;
  }
}
