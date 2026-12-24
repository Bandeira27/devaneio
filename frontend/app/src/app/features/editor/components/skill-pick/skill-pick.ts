import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import type { RulesView, SkillInfo } from '@contract/api_responses';
import { skillsByAttribute, type SkillGroup } from '@shared/game/skill-groups';
import { DvChoice, type ChoiceOption } from '@shared/ui/choice/choice';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';

/** A partir de quantas habilidades vale oferecer a busca. */
const MANY = 13;

/**
 * As habilidades que o jogador pode testar: todas as do sistema, ou só as escolhidas. Só na segunda a lista aparece,
 * agrupada pelo atributo de cada uma e lado a lado, com busca quando são muitas.
 *
 * A campanha guarda "todas" como lista vazia, então "só as que eu escolher" sem nenhuma marcada ainda vale como todas: a
 * tela diz isso até haver uma. Voltar a "todas" não esquece as marcadas, para quem mudar de ideia. Uma habilidade
 * marcada que o sistema não tem mais aparece à parte, para poder ser tirada.
 */
@Component({
  selector: 'dv-skill-pick',
  imports: [DvChoice, DvField, DvInput],
  templateUrl: './skill-pick.html',
  styleUrl: './skill-pick.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SkillPick {
  readonly rules = input.required<RulesView>();
  /** Os ids escolhidos; vazio quer dizer todas. */
  readonly selected = input.required<readonly string[]>();
  readonly error = input('');
  readonly changed = output<string[]>();

  protected readonly fieldValue = fieldValue;
  protected readonly query = signal('');
  /** Escolhendo uma a uma? Fica assim mesmo sem nenhuma marcada, que na campanha seria "todas". */
  protected readonly choosing = linkedSignal<boolean, boolean>({
    source: () => this.selected().length > 0,
    computation: (some, before) => some || (before?.value ?? false),
  });
  /** As marcadas da última vez, para voltar a elas. */
  private kept: readonly string[] = [];

  protected readonly modes = computed<ChoiceOption[]>(() => [
    { value: 'all', label: `Todas as do sistema (${this.rules().skills.length})` },
    { value: 'some', label: 'Só as que eu escolher' },
  ]);
  protected readonly many = computed(() => this.rules().skills.length >= MANY);
  protected readonly count = computed(
    () => `${this.selected().length} de ${this.rules().skills.length} escolhidas`,
  );
  protected readonly groups = computed<SkillGroup[]>(() => {
    const wanted = plain(this.query().trim());
    const known = new Set(this.rules().skills.map((s) => s.id));
    const gone = this.selected()
      .filter((id) => !known.has(id))
      .map((id): SkillInfo => ({ id, name: id, description: '', formula: '' }));
    return [
      ...skillsByAttribute(this.rules()),
      ...(gone.length > 0 ? [{ title: 'O sistema não tem mais', skills: gone }] : []),
    ]
      .map((group) => ({
        ...group,
        skills: group.skills.filter((s) => plain(s.name).includes(wanted)),
      }))
      .filter((group) => group.skills.length > 0);
  });

  protected setMode(mode: string): void {
    if (mode === 'all') {
      this.kept = this.selected();
      this.choosing.set(false);
      this.changed.emit([]);
    } else {
      this.choosing.set(true);
      if (this.kept.length > 0) {
        this.changed.emit([...this.kept]);
      }
    }
  }

  protected toggle(id: string, on: boolean): void {
    const now = this.selected();
    this.changed.emit(on ? [...now, id] : now.filter((one) => one !== id));
  }
}

function plain(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}
