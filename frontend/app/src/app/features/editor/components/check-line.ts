import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { DvBlank, type BlankOption } from '@shared/ui/blank/blank';

/** O que há numa linha de teste: a habilidade, a dificuldade e, numa regra, quem testa. */
export interface CheckParts {
  target?: string;
  skill: string;
  difficulty: string;
}

/**
 * A linha de um teste de habilidade, com lacunas: quem testa (só numa regra; numa ação é sempre quem a usa), a habilidade e
 * a dificuldade. Os ramos "se passar" e "se falhar" são outras linhas do roteiro. Avisa com `edited` só o que mudou.
 */
@Component({
  selector: 'dv-check-line',
  imports: [DvBlank],
  templateUrl: './check-line.html',
  styleUrl: './rule-line.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CheckLine {
  readonly check = input.required<CheckParts>();
  readonly skills = input.required<readonly BlankOption[]>();
  readonly difficulties = input.required<readonly BlankOption[]>();
  /** Quem pode testar; vazio numa ação, em que ninguém escolhe. */
  readonly testers = input<readonly BlankOption[]>([]);
  /** O que o servidor disse deste teste, ou `''`. */
  readonly problem = input('');
  readonly edited = output<Partial<CheckParts>>();

  /** Quem testa deixou de valer (o gatilho mudou): o motivo, ou `''`. */
  protected readonly testerProblem = computed(() => {
    const chosen = this.testers().find((t) => t.value === this.check().target);
    return chosen?.disabled ? (chosen.hint ?? '').toLowerCase() : '';
  });
  /** A dificuldade saiu do sistema: o problema é dela, e não da habilidade. */
  protected readonly badDifficulty = computed(
    () => !this.difficulties().some((d) => d.value === this.check().difficulty),
  );
}
