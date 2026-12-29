import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { DvBadge, type BadgeTone } from '@shared/ui/badge/badge';
import { DvButton } from '@shared/ui/button/button';
import { DvDisclosure } from '@shared/ui/disclosure/disclosure';
import { focusElement } from '@shared/ui/focus';
import { DvIcon, type IconName } from '@shared/ui/icon/icon';
import { DvSelect } from '@shared/ui/select/select';
import { DvState } from '@shared/ui/state/state';
import { DvStepper } from '@shared/ui/stepper/stepper';
import { EditorDesk } from '../../../features/editor/editor-desk';
import { EditorStore } from '../../../features/editor/editor.store';
import { DEMOS, START, type Outcome, type Situation } from './simulate';

/** Em que pé está o teste: com resultado, à espera do servidor ou sem resposta dele. */
export type TestPhase = 'ready' | 'loading' | 'error';

const VERDICT: Record<Outcome['ran'], { tone: BadgeTone; icon: IconName; label: string }> = {
  then: { tone: 'ok', icon: 'ok', label: 'Dispara' },
  otherwise: { tone: 'info', icon: 'go', label: 'Roda o senão' },
  none: { tone: 'warn', icon: 'close', label: 'Não dispara' },
};

/**
 * Protótipo (#172) de "Testar esta regra": uma parte que abre embaixo do roteiro, para ajustar a regra e o teste sem perder
 * nenhum dos dois de vista. À esquerda a situação (o evento do gatilho já preenchido e só o que a regra consulta); à direita o
 * resultado, que se refaz a cada ajuste: se dispara, cada condição com o que foi achado, o que muda e as outras regras que
 * dispararam junto. Em tela estreita, um embaixo do outro. As contas são de demonstração (`simulate.ts`): mudar o
 * roteiro não muda o resultado.
 */
@Component({
  selector: 'dv-demo-rule-test',
  imports: [
    DvBadge,
    DvButton,
    DvDisclosure,
    DvIcon,
    DvSelect,
    DvState,
    DvStepper,
    NgTemplateOutlet,
    RouterLink,
  ],
  templateUrl: './rule-test.html',
  styleUrl: './rule-test.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DemoRuleTest {
  readonly ruleId = input.required<string>();
  readonly open = input(false);
  readonly startPhase = input<TestPhase>('ready');
  /** O que já vem ajustado, para a story abrir num resultado. */
  readonly adjusted = input<Partial<Situation>>({});

  protected readonly desk = inject(EditorDesk);
  protected readonly store = inject(EditorStore);
  protected readonly stands = [
    { value: 'up', label: 'De pé' },
    { value: 'down', label: 'Caído' },
  ];

  protected readonly phase = linkedSignal(() => this.startPhase());
  protected readonly situation = linkedSignal<Situation>(() => ({ ...START, ...this.adjusted() }));
  private readonly roll = signal(0);
  protected readonly demo = computed(() => DEMOS[this.ruleId()]);
  protected readonly outcome = computed(() => this.demo()?.run(this.situation(), this.roll()));
  protected readonly verdict = computed(() => VERDICT[this.outcome()?.ran ?? 'none']);
  protected readonly atStart = computed(() => {
    const now = this.situation();
    return (
      now.stress === START.stress &&
      now.raised === START.raised &&
      now.bramDown === START.bramDown &&
      now.turn === START.turn
    );
  });
  protected readonly why = computed(() => {
    const outcome = this.outcome();
    if (outcome === undefined || outcome.conditions.length === 0) {
      return 'A regra não tem condições: dispara sempre que isso acontece.';
    }
    return outcome.ran === 'then'
      ? 'As condições valem.'
      : outcome.ran === 'otherwise'
        ? 'As condições não valem, então vale o “senão”.'
        : 'As condições não valem. Veja abaixo o que faltou.';
  });

  /** O que o leitor de tela ouve a cada ajuste ou rolagem: o veredito e o que mudou, numa região só. */
  protected readonly spoken = computed(() => {
    const outcome = this.outcome();
    return this.phase() !== 'ready' || outcome === undefined
      ? ''
      : [`${this.verdict().label}.`, ...outcome.changes].join(' ');
  });
  private readonly resultTitle = viewChild<ElementRef<HTMLElement>>('resultTitle');

  protected retry(): void {
    this.phase.set('ready');
    const title = this.resultTitle();
    if (title) {
      focusElement(title.nativeElement); // o botão tocado some com o erro
    }
  }

  protected set(patch: Partial<Situation>): void {
    this.situation.update((now) => ({ ...now, ...patch }));
  }

  protected reset(): void {
    this.situation.set(START);
  }

  protected rollAgain(): void {
    this.roll.update((n) => n + 1);
  }
}
