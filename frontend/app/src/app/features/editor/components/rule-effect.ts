import { rangeText } from '@shared/game/amount-range';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type { Campaign } from '@contract/api_responses';
import {
  effectKind,
  type ActionScope,
  magnitude,
  ofWho,
  signOf,
  targetChoices,
  targetProblem,
  targetValue,
  withSign,
  withTarget,
  type Effect,
  type Tester,
} from '@shared/game/rule-edit';
import { DvBlank, type BlankOption } from '@shared/ui/blank/blank';
import { DvBlankField } from '@shared/ui/blank/blank-field';
import type { RuleVocabulary } from './rule-vocabulary';

/**
 * Um efeito do "então" numa linha com lacunas: quem, o sentido ("ganha"/"perde", "melhora"/"piora"), o quanto
 * (número, dado ou conta) e o recurso, item, fato ou marco. O alvo que não vale mais (o gatilho mudou) fica marcado
 * com o motivo; `problem` é o que o servidor disse do quanto deste efeito. Avisa com `edited`.
 */
@Component({
  selector: 'dv-rule-effect',
  imports: [DvBlank, DvBlankField],
  templateUrl: './rule-effect.html',
  styleUrl: './rule-line.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RuleEffect {
  readonly effect = input.required<Effect>();
  readonly actor = input.required<boolean>();
  readonly campaign = input.required<Campaign>();
  readonly vocabulary = input.required<RuleVocabulary>();
  /** O que o servidor disse do quanto deste efeito ("fórmula usa 'XYZ', que não existe"), ou `''`. */
  readonly problem = input('');
  /** Dentro de uma ação própria: quem usa e o alvo escolhido entram nas lacunas de "quem" (`null` numa regra). */
  readonly scope = input<ActionScope | null>(null);
  /** No ramo de um teste, quem ele manda testar: ali "essa pessoa" é quem testou, e sempre há uma. */
  readonly tester = input<Tester | null>(null);
  readonly edited = output<Effect>();

  private readonly choices = computed(() =>
    targetChoices(
      this.effect(),
      this.actor() || this.tester() !== null,
      this.campaign(),
      this.scope(),
      this.tester(),
    ),
  );

  protected readonly kind = computed(() => effectKind(this.effect()));

  /** Os alvos, com o motivo dos que não valem; `of` escreve "dessa pessoa", "de cada personagem"... */
  protected targets(of: boolean): BlankOption[] {
    const byEvent = this.scope() === null && this.tester() === null;
    return this.choices().map((t) => ({
      value: t.value,
      label: of ? ofWho(t.label) : t.label,
      disabled: t.reason !== '',
      hint: t.reason || (t.value === 'actor' && byEvent ? 'Quem o evento afetou' : undefined),
    }));
  }
  protected readonly target = computed(() => targetValue(this.effect()));
  protected readonly targetProblem = computed(() =>
    targetProblem(
      this.effect(),
      this.actor() || this.tester() !== null,
      this.campaign(),
      this.scope(),
      this.tester(),
    ).toLowerCase(),
  );

  /** O texto do quanto (sem o sinal, que mora na lacuna do sentido quando há uma). */
  protected readonly amount = computed(() => {
    const e = this.effect();
    switch (e.effect) {
      case 'change_resource':
      case 'change_disposition':
        return magnitude(e.by);
      case 'set_resource':
        return e.to;
      case 'damage':
      case 'heal':
        return e.amount;
      default:
        return '';
    }
  });
  /** O que a quantia dá na prática ("de 1 a 5, conforme a ficha"): só o nome de um atributo não diria quanto. */
  protected readonly range = computed(() => {
    const never = this.kind() === 'damage' || this.kind() === 'heal' ? 0 : undefined; // o motor não fere nem cura negativo
    return rangeText(this.amount(), this.vocabulary().formulaNames, never);
  });
  protected readonly amountProblem = computed(() =>
    this.amount().trim() === '' ? 'falta o quanto' : this.problem(),
  );
  protected readonly sign = computed(() => {
    const e = this.effect();
    return 'by' in e && signOf(e.by) < 0 ? '-1' : '1';
  });

  protected readonly gains = [
    { value: '1', label: 'ganha' },
    { value: '-1', label: 'perde' },
  ];
  protected readonly moods = [
    { value: '1', label: 'melhora' },
    { value: '-1', label: 'piora' },
  ];
  protected readonly itemMoves = [
    { value: 'give_item', label: 'recebe' },
    { value: 'take_item', label: 'perde' },
  ];
  protected readonly beatMoves = [
    { value: 'activate_beat', label: 'começa' },
    { value: 'complete_beat', label: 'é concluído' },
    { value: 'fail_beat', label: 'falha' },
  ];

  protected patch(patch: Record<string, unknown>): void {
    this.edited.emit({ ...this.effect(), ...patch } as Effect);
  }

  protected setTarget(value: string): void {
    this.edited.emit(withTarget(this.effect(), value));
  }

  protected setAmount(text: string): void {
    const e = this.effect();
    switch (e.effect) {
      case 'change_resource':
      case 'change_disposition': {
        // Um "-" digitado no começo inverte o sentido (ganha vira perde), em vez de sumir.
        const flip = text.trimStart().startsWith('-');
        const sign = flip ? (signOf(e.by) > 0 ? -1 : 1) : signOf(e.by);
        this.patch({ by: withSign(flip ? text.trimStart().slice(1) : text, sign) });
        return;
      }
      case 'set_resource':
        this.patch({ to: text });
        return;
      case 'damage':
      case 'heal':
        this.patch({ amount: text });
        return;
    }
  }

  protected setSign(value: string): void {
    const e = this.effect();
    if ('by' in e) {
      this.patch({ by: withSign(e.by, value === '-1' ? -1 : 1) });
    }
  }
}
