import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { Rule } from '@contract/api_responses';
import { replaceAt } from '@shared/game/campaign-edit';
import { hidesLines } from '@shared/game/condition-tree';
import type { ScriptDoc } from '@shared/game/script';
import { DvDisclosure } from '@shared/ui/disclosure/disclosure';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { AmountNote } from '../components/amount-note/amount-note';
import { GameReading } from '../components/game-reading/game-reading';
import { ItemProblems } from '../components/item-problems';
import { NameIdFields } from '../components/name-id-fields';
import { RuleCycle } from '../components/rule-cycle/rule-cycle';
import { Script } from '../components/script/script';
import { EditorStore } from '../editor.store';

/** As frases do servidor que a tela já mostra no lugar dela: o quanto de um efeito e a confirmação de ciclo. */
const SHOWN_IN_PLACE = /, efeito \d+:|cycle_ack confirma/;
/** O "essa pessoa" que sobrou: só se mostra no lugar quando a tela mostra todas as condições em linhas. */
const ACTOR_LEFT = /não tem 'essa pessoa'/;

/**
 * Uma regra da campanha: o nome, o roteiro ("quando", "se", "então"), a confirmação de ciclo, se ela está num, e a frase
 * do servidor. Cada mudança já vale na campanha e é conferida; erro só impede gravar.
 */
@Component({
  selector: 'dv-rule-form',
  imports: [
    AmountNote,
    DvDisclosure,
    DvField,
    DvInput,
    GameReading,
    ItemProblems,
    NameIdFields,
    RuleCycle,
    Script,
  ],
  templateUrl: './rule-form.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'dv-stack' },
})
export class RuleForm {
  /** A posição na lista da campanha. */
  readonly position = input.required<number>();

  protected readonly store = inject(EditorStore);
  protected readonly item = computed(() => this.store.campaign()?.rules[this.position()]);
  protected readonly fieldValue = fieldValue;

  /** As frases do servidor que já aparecem no lugar delas, e não se repetem em cima. */
  protected readonly shownInPlace = (text: string): boolean =>
    SHOWN_IN_PLACE.test(text) ||
    (ACTOR_LEFT.test(text) && (this.item()?.when ?? []).every((c) => !hidesLines(c)));

  protected patch(rule: Rule, patch: Partial<Rule>): void {
    this.store.replaceIn('rules', this.position(), { ...rule, ...patch });
  }

  protected setDoc(doc: ScriptDoc): void {
    this.store.replaceIn('rules', this.position(), doc as Rule);
  }

  protected setName(rule: Rule, name: string): void {
    const index = this.position();
    this.store.rename('rule', rule.id, name, (c) => ({
      ...c,
      rules: replaceAt(c.rules, index, { ...rule, name }),
    }));
  }
}
