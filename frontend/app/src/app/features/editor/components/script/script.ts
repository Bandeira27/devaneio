import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  linkedSignal,
  output,
} from '@angular/core';
import type { Own } from '@shared/game/campaign-edit';
import type { ValidationIssue } from '@contract/api_responses';
import { scopeOf } from '@shared/game/action-edit';
import { effectCount, hasActor } from '@shared/game/rule-edit';
import {
  insertPiece,
  linesOf,
  moveLine,
  removeLine,
  replaceLine,
  withLinesOf,
  type LineValue,
  type Piece,
  type ScriptDoc,
  type ScriptLine,
  type Slot,
} from '@shared/game/script';
import type { SuggestContext } from '@shared/game/script-suggest';
import { DvButton } from '@shared/ui/button/button';
import { DvHelp } from '@shared/ui/help/help';
import { DvTooltip } from '@shared/ui/tooltip/tooltip';
import { DvIcon } from '@shared/ui/icon/icon';
import { EditorStore } from '../../editor.store';
import { ScriptEntry } from './script-entry';
import { ScriptLineView } from './script-line';

/** O que o roteiro mostra e de quem ele é: quando muda por fora, a história recomeça. */
interface State {
  content: string;
  scope: string;
}

let nextId = 0;

/** O número de uma linha, que é o cabo dela: ali valem as teclas e ali o foco volta. */
const HANDLE = '[data-handle]';
/** O número do passo numa frase do servidor ("ação 'x' (campanha), passo 3: ..."). */
const STEP_NUMBER = /(?:^|, )passo (\d+): /;
/** A primeira parte que se mexe numa linha. */
const CONTENT = 'dv-script-line button, dv-script-line input';

/**
 * Uma regra, uma ação ou uma lista de condições como roteiro: linhas numeradas com recuo, que se leem como código. As
 * partes marcadas de cada linha se trocam com um clique, e uma linha nova se escreve com sugestões do que vale ali. Cada
 * mudança já sai por `docChange`; quem usa a põe na campanha.
 *
 * - `path`: onde o documento mora na campanha (`rules.2`, `beats.0.activate_when`), para o erro do servidor ir à linha dele.
 * - `head`, `empty`: só nas condições sozinhas: o começo da frase ("começa quando") e o que vale sem nenhuma.
 *
 * Teclado: o número é o cabo da linha. Nele, as setas andam, Enter escreve embaixo, Backspace ou Delete apaga, e Alt com
 * as setas move; Ctrl+Z desfaz em qualquer lugar do roteiro, menos dentro de um campo. Toque ou clique no número mostra
 * os mesmos comandos em botões.
 *
 * Foco: a linha nova o recebe na primeira parte que se mexe; mover o leva junto; apagar o deixa na linha que ocupou o
 * lugar. Desfazer guarda as mudanças feitas aqui e volta só as linhas; se elas mudaram por fora, a história recomeça.
 */
@Component({
  selector: 'dv-script',
  imports: [DvHelp, DvTooltip, DvButton, DvIcon, ScriptEntry, ScriptLineView],
  templateUrl: './script.html',
  styleUrl: './script.css',
  host: { '(keydown)': 'keyAnywhere($event)' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Script {
  readonly doc = input.required<ScriptDoc>();
  /** O nome do roteiro para o leitor de tela ("Condições para começar"). */
  readonly label = input.required<string>();
  readonly path = input('');
  readonly head = input('se');
  readonly empty = input('sempre');
  /** O marco ou o fato dono das condições: ele não pode citar a si mesmo. */
  readonly own = input<Own>({});
  /** De quem é o roteiro, quando o componente é reaproveitado entre itens (o assunto de um NPC, numa lista). */
  readonly owner = input('');
  readonly docChange = output<ScriptDoc>();

  protected readonly store = inject(EditorStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly view = inject(ChangeDetectorRef);

  protected readonly id = `dv-script-${nextId++}`;
  protected readonly lines = computed(() => linesOf(this.doc()));
  private readonly action = computed(() => {
    const doc = this.doc();
    return 'steps' in doc ? doc : undefined;
  });
  protected readonly trigger = computed(() => {
    const doc = this.doc();
    return 'on' in doc ? doc.on : undefined;
  });
  private readonly effects = computed(() => {
    const doc = this.doc();
    return 'do' in doc ? effectCount(doc) : 0;
  });
  protected readonly actionName = computed(() => this.action()?.name || '(sem nome)');
  protected readonly scope = computed(() => {
    const action = this.action();
    return action ? scopeOf(action) : null;
  });
  protected readonly actor = computed(() => {
    const trigger = this.trigger();
    return (
      this.action()?.role === 'action' ||
      (!!trigger && hasActor(trigger, this.store.eventsWithActor()))
    );
  });
  /** Só condições: uma peça dentro de outra ficha, sem a ajuda. */
  protected readonly small = computed(() => !this.action() && !this.trigger());

  /** As linhas como texto: diz se elas mudaram, sem contar o nome nem a descrição. */
  private readonly content = computed(() => JSON.stringify(this.lines().map((l) => l.body)));
  /** De quem é e o que ele pode citar: se um id muda (o nome novo de um NPC), o que a história guarda já não vale. */
  private readonly scopeKey = computed(() => {
    const c = this.store.campaign();
    const { beat, fact } = this.own();
    const ids = (list: readonly { id: string }[] = [], own?: string): string[] =>
      list.map((x) => x.id).filter((id) => id !== own);
    return JSON.stringify([
      this.owner(),
      [
        ids(c?.locations),
        ids(c?.npcs),
        ids(c?.beats, beat),
        ids(c?.facts, fact),
        ids(c?.resources),
      ],
    ]);
  });
  private readonly state = computed(() => ({ content: this.content(), scope: this.scopeKey() }), {
    equal: (a, b) => a.content === b.content && a.scope === b.scope,
  });
  /** O conteúdo que este roteiro acabou de gravar: outro qualquer veio de fora. */
  private mine = '';
  private keep<T>(fallback: T) {
    return (now: State, before?: { source: State; value: T }): T =>
      before !== undefined && now.content === this.mine && now.scope === before.source.scope
        ? before.value
        : fallback;
  }
  /** A linha com os comandos à vista. */
  protected readonly current = linkedSignal<State, string>({
    source: this.state,
    computation: this.keep(''),
  });
  /** A linha em branco aberta: `>chave` embaixo de uma linha, `+lista` no fim de uma parte, ou `''`. */
  protected readonly writing = linkedSignal<State, string>({
    source: this.state,
    computation: this.keep(''),
  });
  protected readonly past = linkedSignal<State, readonly ScriptDoc[]>({
    source: this.state,
    computation: this.keep<readonly ScriptDoc[]>([]),
  });
  /** O campo de texto em que se está escrevendo: enquanto for o mesmo, é uma mudança só para desfazer. */
  private typingIn: Element | null = null;

  // --- o que cada linha diz ----------------------------------------------------------------

  /** Em que linha esta está dentro (o número dela), para quem não vê o recuo; 0 se em nenhuma. */
  protected parentOf(index: number): number {
    const lines = this.lines();
    const depth = lines[index]?.depth ?? 0;
    for (let i = index - 1; i >= 0; i--) {
      if ((lines[i]?.depth ?? 0) < depth) {
        return i + 1;
      }
    }
    return 0;
  }

  protected problemOf(line: ScriptLine): string {
    const at = `${this.path()}.${line.path}`;
    switch (line.body.type) {
      case 'condition':
        return this.store.errorAt(at);
      case 'effect':
      case 'check': {
        // O erro é da linha ou de um campo dela (`do.0.amount`); os dos ramos têm linha própria.
        const own = (rest: string) => rest === '' || /^\.(?!on_(pass|fail)\.)/.test(rest);
        return this.said((e) => e.path.startsWith(at) && own(e.path.slice(at.length)));
      }
      case 'step': {
        // O servidor aponta o passo de fora e diz o número contando os de dentro, na ordem em que eles se leem aqui.
        const steps = this.lines().filter((l) => l.body.type === 'step');
        const number = steps.indexOf(line) + 1;
        return this.said((e) => {
          const cited = STEP_NUMBER.exec(e.message)?.[1];
          return cited === undefined
            ? e.path === at
            : Number(cited) === number && e.path.startsWith(`${this.path()}.steps.`);
        });
      }
      default:
        return ''; // o de um grupo aparece nas linhas dele
    }
  }

  /** As frases do servidor que casam, sem o "passo 3:" do começo: a linha já diz qual é. */
  private said(match: (error: ValidationIssue) => boolean): string {
    return this.store
      .errors()
      .filter(match)
      .map((e) => (e.detail || e.message).replace(STEP_NUMBER, ''))
      .join('; ');
  }

  protected tailLabel(slot: Slot): string {
    switch (slot.accepts) {
      case 'condition':
        return 'condição';
      case 'effect':
        return slot.list !== 'otherwise' ? 'efeito' : slot.at === 0 ? 'senão' : 'efeito, no senão';
      case 'branch':
        return slot.list.endsWith('on_pass') ? 'efeito, se passar' : 'efeito, se falhar';
      case 'step':
        return 'passo';
      case 'leaf':
        return slot.list.endsWith('on_pass') ? 'passo, se passar' : 'passo, se falhar';
    }
  }

  protected contextOf(slot: Slot): SuggestContext | null {
    const choices = this.store.conditionChoices();
    const words = this.store.vocabulary();
    return (
      choices &&
      words && {
        accepts: slot.accepts,
        groups: slot.groups,
        choices,
        words,
        difficulties: (this.store.rules()?.difficulties ?? []).map((d) => d.id),
        actor: slot.accepts === 'branch' || this.actor(),
        trigger: this.trigger(),
        action: this.action(),
        tester: slot.tester,
        own: this.own(),
        effects: this.effects(),
      }
    );
  }

  // --- mudar -------------------------------------------------------------------------------

  private save(next: ScriptDoc): void {
    if (this.store.locked()) {
      return;
    }
    this.past.update((past) => [...past, this.doc()]);
    this.emit(next);
  }

  private emit(next: ScriptDoc): void {
    this.mine = JSON.stringify(linesOf(next).map((l) => l.body));
    this.docChange.emit(next);
  }

  protected edit(line: ScriptLine, value: LineValue): void {
    const next = replaceLine(this.doc(), line.key, value);
    const field =
      document.activeElement instanceof HTMLInputElement ? document.activeElement : null;
    if (field !== null && field === this.typingIn && this.past().length > 0) {
      this.emit(next);
    } else {
      this.save(next);
    }
    this.typingIn = field;
  }

  protected write(id: string): void {
    this.current.set('');
    this.writing.set(id);
    // Desenha e foca já: esperar o próximo quadro perderia as primeiras letras de quem digita logo depois do Enter.
    this.view.detectChanges();
    this.host.nativeElement.querySelector<HTMLElement>('dv-script-entry input')?.focus();
  }

  protected place(slot: Slot, piece: Piece): void {
    const { doc, key } = insertPiece(this.doc(), slot, piece);
    this.typingIn = null;
    this.writing.set('');
    this.save(doc);
    this.focus(key, CONTENT);
  }

  protected cancel(key: string, byKey: boolean): void {
    this.writing.set('');
    if (byKey) {
      this.focus(key, HANDLE);
    }
  }

  protected move(line: ScriptLine, delta: -1 | 1): void {
    const moved = moveLine(this.doc(), line.key, delta);
    if (moved !== null) {
      this.typingIn = null;
      this.current.set(moved.key);
      this.save(moved.doc);
      this.focus(moved.key, HANDLE);
    }
  }

  protected erase(line: ScriptLine, index: number): void {
    const next = removeLine(this.doc(), line.key);
    if (next === null) {
      this.current.set(line.key); // mostra por que ela não sai
      return;
    }
    const left = linesOf(next);
    const key = left[Math.min(index, left.length - 1)]?.key ?? '';
    this.typingIn = null;
    this.current.set(key);
    this.save(next);
    this.focus(key, HANDLE);
  }

  protected undo(): void {
    const last = this.past().at(-1);
    if (last === undefined || this.store.locked()) {
      return;
    }
    const at = this.focusedLine();
    this.typingIn = null;
    this.current.set('');
    this.writing.set('');
    this.past.update((past) => past.slice(0, -1));
    this.emit(withLinesOf(this.doc(), last));
    this.keepFocus(at);
  }

  /** A posição da linha em que o foco está; no botão de desfazer, a última. */
  private focusedLine(): number {
    const key = document.activeElement?.closest<HTMLElement>('[data-key]')?.dataset['key'];
    const at = this.lines().findIndex((l) => l.key === key);
    return at < 0 ? this.lines().length - 1 : at;
  }

  /** Se a linha (ou o botão) que tinha o foco saiu, ele vai à linha mais perto: outro Ctrl+Z continua valendo. */
  private keepFocus(at: number): void {
    afterNextRender(
      () => {
        const now = document.activeElement;
        if (!this.host.nativeElement.contains(now) || now?.matches(':disabled')) {
          const handles = this.host.nativeElement.querySelectorAll<HTMLElement>(HANDLE);
          handles[Math.min(at, handles.length - 1)]?.focus();
        }
      },
      { injector: this.injector },
    );
  }

  // --- teclado -----------------------------------------------------------------------------

  /**
   * As teclas que valem no roteiro inteiro: Ctrl+Z desfaz (num campo, desfaz o que se digitou, como sempre) e, num campo
   * de número, Enter abre a linha de baixo.
   */
  protected keyAnywhere(event: KeyboardEvent): void {
    const target = event.target as HTMLElement;
    const typing = target instanceof HTMLInputElement;
    if (
      !typing &&
      (event.ctrlKey || event.metaKey) &&
      !event.shiftKey &&
      event.key.toLowerCase() === 'z'
    ) {
      event.preventDefault();
      this.undo();
    } else if (typing && event.key === 'Enter') {
      const key = target.closest<HTMLElement>('[data-key]')?.dataset['key'];
      if (key !== undefined) {
        event.preventDefault();
        this.write(`>${key}`);
      }
    }
  }

  protected keyOnHandle(event: KeyboardEvent, line: ScriptLine, index: number): void {
    const delta = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : null;
    if (event.key === 'Enter') {
      event.preventDefault();
      this.write(`>${line.key}`);
    } else if (event.key === 'Backspace' || event.key === 'Delete') {
      event.preventDefault();
      this.erase(line, index);
    } else if (delta !== null) {
      event.preventDefault();
      if (event.altKey) {
        this.move(line, delta);
      } else {
        const next = this.lines()[index + delta]?.key;
        if (next !== undefined) {
          this.current.set(next);
          this.focus(next, HANDLE);
        }
      }
    }
  }

  private focus(key: string, selector: string): void {
    afterNextRender(
      () =>
        this.host.nativeElement
          .querySelector(`[data-key="${key}"]`)
          ?.querySelector<HTMLElement>(selector)
          ?.focus(),
      { injector: this.injector },
    );
  }
}
