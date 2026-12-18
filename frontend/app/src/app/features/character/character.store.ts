import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import type { LibraryCharacterView, RulesView, TableView } from '@contract/api_responses';
import { ApiClient } from '@core/api/api-client';
import { isRetryable, messageOf } from '@core/api/api-failure';
import { withStaleRetry } from '@core/api/stale-retry';
import { SessionStore } from '@core/session/session-store';
import { Toasts } from '@shared/ui/toast/toasts';
import { CommandError, join } from '@shared/game/commands';
import { normalizeName, slugify, uniqueId, validateName } from '@shared/game/names';
import { attributeDefaults, clampAttribute } from '@shared/game/rules';
import { llmNoticeOf } from '@shared/game/llm-notice';
import type { LoadState } from '@shared/game/load-state';

/** O teto do inventário no servidor (`MAX_INVENTORY`): o que passa disso não é enviado. */
const MAX_ITEMS = 30;

/** Criar o personagem: nome e atributos do sistema viram uma linha `entrar` que o motor valida. */
@Injectable()
export class CharacterStore {
  private readonly api = inject(ApiClient);
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  private readonly toasts = inject(Toasts);

  readonly tableId = signal('');
  readonly state = signal<LoadState>('loading');
  readonly loadError = signal('');
  /** Vale tentar de novo (rede, tempo, servidor)? Mesa que sumiu ou sessão vencida não melhoram tentando. */
  readonly loadRetryable = signal(true);
  readonly table = signal<TableView | null>(null);
  readonly rules = signal<RulesView | null>(null);
  private readonly taken = signal<string[]>([]);

  readonly name = signal('');
  readonly values = signal<Record<string, number>>({});
  readonly nameError = signal('');
  /** O que o jogador escreveu nos campos da ficha, por campo. */
  readonly sheet = signal<Record<string, string>>({});
  /** O id do personagem depois do `entrar`: com ele, tentar de novo só regrava a ficha, nunca cria outro. */
  readonly created = signal<string | null>(null);
  /** O personagem existe mas a ficha não foi salva: só então a tela vira "Salvar de novo" (não durante o envio normal). */
  readonly retry = signal(false);
  /** A vida máxima que o servidor prevê para os atributos de agora; `null` se é sorteada, `undefined` se ainda não se sabe. */
  readonly maxHp = signal<number | null | undefined>(undefined);
  private previewTicket = 0;
  readonly saving = signal(false);
  readonly error = signal('');

  /** A mesa abre pela conta (sem token de convidado): só então a biblioteca da conta está à mão. */
  readonly withAccount = computed(() => this.session.usesAccount(this.tableId()));
  /** A biblioteca da conta (`null` enquanto não leu ou se a leitura falhou: a criação normal segue valendo). */
  readonly library = signal<LibraryCharacterView[] | null>(null);
  readonly libraryError = signal('');
  readonly fitting = signal(false);
  /** Do personagem da biblioteca já escolhido: o nome dele, o que o servidor disse que ficou de fora e o inventário. */
  readonly usedFrom = signal('');
  readonly leftOut = signal<string[]>([]);
  private readonly libraryItems = signal<string[]>([]);

  readonly isHost = computed(() => this.table()?.role === 'host');
  /** Para onde "voltar" leva: o anfitrião, às mesas da campanha; quem foi convidado, ao início (a mesa fica guardada em "Continuar"). */
  readonly backLink = computed<string[]>(() => {
    const campaign = this.table()?.campaign.id;
    return this.isHost() && campaign ? ['/c', campaign, 'mesas'] : ['/'];
  });
  readonly backLabel = computed(() => (this.isHost() ? 'Voltar às mesas' : 'Voltar ao início'));
  readonly llmNotice = computed(() => llmNoticeOf(this.table()));
  /** O id do personagem: o nome em slug, com sufixo se já houver outro (ou um NPC) com ele. */
  readonly characterId = computed(() =>
    uniqueId(slugify(normalizeName(this.name())), this.taken()),
  );

  async load(): Promise<void> {
    const tableId = this.tableId();
    this.state.set('loading');
    this.loadError.set('');
    this.loadRetryable.set(true);
    try {
      const [table, rules, campaign] = await Promise.all([
        firstValueFrom(this.api.table(tableId)),
        firstValueFrom(this.api.rules(tableId)),
        firstValueFrom(this.api.campaign(tableId)),
      ]);
      const me = table.players.find((player) => player.id === table.you);
      if (me !== undefined && me.character_ids.length > 0) {
        await this.router.navigate(['/mesa', tableId], { replaceUrl: true });
        return;
      }
      this.table.set(table);
      this.rules.set(rules);
      this.taken.set([
        ...Object.keys(table.state.characters),
        ...campaign.npcs.map((npc) => npc.id),
      ]);
      this.values.set(attributeDefaults(rules));
      if (this.name() === '') {
        this.name.set(me?.name ?? ''); // o personagem nasce com o nome de quem joga; dá para trocar
      }
      this.state.set('ready');
      void this.refreshPreview();
      void this.loadLibrary();
    } catch (error) {
      this.session.forgetIfLost(tableId, error);
      this.loadError.set(messageOf(error));
      this.loadRetryable.set(isRetryable(error));
      this.state.set('failed');
    }
  }

  private async loadLibrary(): Promise<void> {
    if (!this.withAccount() || this.library() !== null) {
      return;
    }
    try {
      this.library.set(await firstValueFrom(this.api.myCharacters()));
    } catch (error) {
      this.libraryError.set(
        `Não consegui abrir a sua biblioteca: ${messageOf(error)} Você ainda pode criar do zero.`,
      );
    }
  }

  /**
   * Pede ao servidor como o personagem da biblioteca cabe nesta mesa e preenche o formulário com a proposta (nome,
   * atributos se couberem, textos da ficha e itens). Não cria nada: quem cria é o "Salvar", pelo caminho de sempre, e o
   * servidor valida tudo de novo. O que ficou de fora vai para `leftOut`, para a tela dizer.
   */
  async useFromLibrary(id: string): Promise<void> {
    const chosen = this.library()?.find((one) => one.id === id);
    if (chosen === undefined || this.fitting()) {
      return;
    }
    this.fitting.set(true);
    this.libraryError.set('');
    try {
      const fit = await firstValueFrom(this.api.fitCharacter(id, { table_id: this.tableId() }));
      this.name.set(fit.name);
      this.nameError.set('');
      this.error.set('');
      const rules = this.rules();
      if (rules !== null) {
        this.values.set(
          Object.keys(fit.attributes).length > 0 ? fit.attributes : attributeDefaults(rules),
        );
      }
      this.sheet.set(fit.sheet);
      this.libraryItems.set(fit.inventory);
      this.leftOut.set(fit.left_out);
      this.usedFrom.set(chosen.name);
      void this.refreshPreview();
    } catch (error) {
      this.libraryError.set(messageOf(error));
    } finally {
      this.fitting.set(false);
    }
  }

  setName(value: string): void {
    this.name.set(value);
    this.nameError.set('');
    this.error.set('');
  }

  setField(change: { id: string; value: string }): void {
    this.sheet.update((all) => ({ ...all, [change.id]: change.value }));
    this.error.set('');
  }

  setAttribute(id: string, value: number): void {
    const attribute = this.rules()?.attributes.find((a) => a.id === id);
    if (attribute !== undefined) {
      this.values.update((all) => ({ ...all, [id]: clampAttribute(attribute, value) }));
      void this.refreshPreview();
    }
  }

  /** O valor de cada atributo agora: o escolhido ou, se ainda não mexeram, o padrão. */
  readonly effective = computed<Record<string, number>>(() =>
    Object.fromEntries(
      (this.rules()?.attributes ?? []).map((a) => [a.id, this.values()[a.id] ?? a.default]),
    ),
  );
  /** O kit do autor, com a arma pelo nome (o resto como está escrito). */
  readonly kit = computed<string[]>(() => {
    const rules = this.rules();
    return (rules?.starting_kit ?? []).map(
      (item) => rules?.weapons.find((w) => w.id === item)?.name ?? item,
    );
  });
  /**
   * Pede ao servidor a vida dos atributos de agora (a fórmula é dele; a tela não a avalia). Só a última pergunta vale, e
   * se falhar o resumo apenas fica sem a vida: ela é um adianto, não impede criar.
   */
  async refreshPreview(): Promise<void> {
    const ticket = ++this.previewTicket;
    try {
      const view = await firstValueFrom(
        this.api.previewCharacter(this.tableId(), { attributes: this.effective() }),
      );
      if (ticket === this.previewTicket) {
        this.maxHp.set(view.max_hp);
      }
    } catch {
      if (ticket === this.previewTicket) {
        this.maxHp.set(undefined);
      }
    }
  }

  /** Cada atributo com o valor escolhido e, se há kit, o inventário, para o resumo da ficha. */
  readonly preview = computed<{ label: string; value: string }[]>(() => {
    const attributes = (this.rules()?.attributes ?? []).map((a) => ({
      label: a.name,
      value: String(this.effective()[a.id]),
    }));
    const hp = this.maxHp();
    const life =
      hp === undefined
        ? []
        : [{ label: 'Vida', value: hp === null ? 'sorteada ao criar' : String(hp) }];
    const bag =
      this.kit().length === 0 ? [] : [{ label: 'Inventário', value: this.kit().join(', ') }];
    return [...attributes, ...life, ...bag];
  });
  /** A soma dos atributos escolhidos. */
  readonly total = computed(() => Object.values(this.effective()).reduce((sum, v) => sum + v, 0));
  /**
   * Quantos pontos faltam gastar (positivo) ou passam do total do sistema (negativo); `null` quando o sistema não fixa
   * total. Só vale para quem ainda vai criar: o servidor confere a soma exata de novo ao salvar.
   */
  readonly remaining = computed<number | null>(() => {
    const budget = this.rules()?.attribute_budget ?? null;
    return budget === null ? null : budget - this.total();
  });
  /** A soma bate com o total do sistema (ou não há total): só então dá para criar. */
  readonly balanced = computed(() => (this.remaining() ?? 0) === 0);

  /** Os atributos diferem dos valores padrão: só então "Restaurar padrão" faz algo. */
  readonly changed = computed(() => {
    const rules = this.rules();
    if (rules === null) {
      return false;
    }
    const defaults = attributeDefaults(rules);
    return rules.attributes.some((a) => this.effective()[a.id] !== (defaults[a.id] ?? a.default));
  });

  useDefaults(): void {
    const rules = this.rules();
    if (rules !== null) {
      this.values.set(attributeDefaults(rules));
      void this.refreshPreview();
    }
  }

  async submit(): Promise<void> {
    const name = normalizeName(this.name());
    const problem = validateName(name);
    this.nameError.set(problem ?? '');
    this.error.set('');
    const table = this.table();
    if (this.created() === null && (problem !== null || table === null || !this.balanced())) {
      return;
    }
    this.saving.set(true);
    try {
      if (this.created() === null) {
        await withStaleRetry(
          (revision) => this.enter(name, revision),
          () => this.table()?.revision ?? 0,
          async () => {
            this.table.set(await firstValueFrom(this.api.table(this.tableId())));
          },
        );
      }
      await this.saveSheet();
      await this.keepLibraryItems();
      await this.router.navigate(['/mesa', this.tableId()], { replaceUrl: true });
    } catch (error) {
      this.retry.set(this.created() !== null);
      this.error.set(this.failureText(error));
    } finally {
      this.saving.set(false);
    }
  }

  /** Os campos escritos, sem os que ficaram em branco (o servidor não precisa de valor vazio). */
  private filled(): Record<string, string> {
    return Object.fromEntries(Object.entries(this.sheet()).filter(([, v]) => v.trim() !== ''));
  }

  private failureText(error: unknown): string {
    const text = error instanceof CommandError ? error.message : messageOf(error);
    return this.created() === null
      ? text
      : `O personagem já foi criado, mas a ficha não foi salva: ${text}`;
  }

  private async enter(name: string, revision: number): Promise<void> {
    const id = this.characterId();
    const line = join(id, name, this.values());
    await firstValueFrom(this.api.command(this.tableId(), { line, revision }));
    this.created.set(id);
  }

  /**
   * Os itens que vieram da biblioteca entram depois do kit do autor, sem repetir o que já está no inventário. Pela mesma
   * rota de edição do jogador: o servidor confere o teto e recusa arma do sistema. Repetir (depois de uma falha) não
   * duplica nada.
   */
  /**
   * Os itens da biblioteca são um extra: se o servidor os recusa (teto com o kit, arma que mudou), o personagem já existe
   * e a pessoa segue para a mesa, com o aviso do que não entrou. Prender a criação num erro que se repete não ajudaria.
   */
  private async keepLibraryItems(): Promise<void> {
    try {
      await this.saveItems();
    } catch (error) {
      this.toasts.show({
        message: `Os itens da biblioteca não foram guardados: ${messageOf(error)}`,
      });
    }
  }

  private async saveItems(): Promise<void> {
    const id = this.created();
    const extra = this.libraryItems();
    if (id === null || extra.length === 0) {
      return;
    }
    const table = await firstValueFrom(this.api.table(this.tableId()));
    const current = table.state.characters[id]?.inventory ?? [];
    const room = Math.max(0, MAX_ITEMS - current.length);
    const missing = extra.filter((item) => !current.includes(item)).slice(0, room);
    if (missing.length > 0) {
      await firstValueFrom(
        this.api.editInventory(this.tableId(), id, { items: [...current, ...missing] }),
      );
    }
  }

  private async saveSheet(): Promise<void> {
    const id = this.created();
    const values = this.filled();
    if (id !== null && Object.keys(values).length > 0) {
      await firstValueFrom(this.api.editSheet(this.tableId(), id, { values }));
    }
  }
}
