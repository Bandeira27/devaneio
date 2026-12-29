import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiClient } from '@core/api/api-client';
import { messageOf } from '@core/api/api-failure';
import type { Rule, RuleTrialView, TrialKnob, TrialOutcome } from '@contract/api_responses';
import { DvBadge, type BadgeTone } from '@shared/ui/badge/badge';
import { DvButton } from '@shared/ui/button/button';
import { DvDisclosure } from '@shared/ui/disclosure/disclosure';
import { DvField } from '@shared/ui/field/field';
import { integerOf } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { focusElement } from '@shared/ui/focus';
import { PENDING_SHOW_AFTER_MS, pendingGate } from '@shared/ui/pending-gate';
import { DvIcon, type IconName } from '@shared/ui/icon/icon';
import { DvSelect } from '@shared/ui/select/select';
import { DvState } from '@shared/ui/state/state';
import { DvStepper } from '@shared/ui/stepper/stepper';
import { Subject, firstValueFrom, takeUntil } from 'rxjs';
import { EditorDesk } from '../../editor-desk';
import { EditorStore } from '../../editor.store';
import { RequestSequence } from '../../request-sequence';

/** Um resultado e as regras da campanha que foi testada: a de agora pode já ter outros nomes e posições. */
interface Tested {
  view: RuleTrialView;
  ruleId: string;
  ruleIds: readonly string[];
}

/** Até quantos passos um número se ajusta com − e +; acima disso, digita-se. */
const MAX_STEPS = 20;

const VERDICT: Record<
  TrialOutcome['ran'],
  { tone: BadgeTone; icon: IconName; label: string; why: string }
> = {
  then: { tone: 'ok', icon: 'ok', label: 'Dispara', why: 'As condições valem.' },
  otherwise: {
    tone: 'info',
    icon: 'go',
    label: 'Roda o senão',
    why: 'As condições não valem, então vale o “senão”.',
  },
  none: {
    tone: 'warn',
    icon: 'close',
    label: 'Não dispara',
    why: 'As condições não valem. Veja abaixo o que faltou.',
  },
};

/**
 * "Testar esta regra" (#172): uma parte que abre embaixo do roteiro, para ajustar a regra e o teste sem perder nenhum dos dois
 * de vista. De um lado a situação (o evento do gatilho já preenchido e só o que a regra consulta); do outro o resultado. Quem
 * testa é o servidor, com o motor de verdade, e nada é gravado; por isso funciona também numa campanha só para ler. Em tela
 * estreita, um embaixo do outro.
 *
 * Estados: fechada (não pede nada); a primeira carga; o resultado, que se refaz a cada ajuste e a cada mudança da campanha já
 * conferida, com o anterior à vista e um aviso enquanto o novo não chega; evento que a campanha não deixa acontecer; falha, com "Tentar de
 * novo"; e campanha com erros, que o motor não roda.
 */
@Component({
  selector: 'dv-rule-trial',
  imports: [
    DvBadge,
    DvButton,
    DvDisclosure,
    DvField,
    DvIcon,
    DvInput,
    DvSelect,
    DvState,
    DvStepper,
    NgTemplateOutlet,
    RouterLink,
  ],
  templateUrl: './rule-trial.html',
  styleUrl: './rule-trial.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RuleTrial {
  readonly rule = input.required<Rule>();

  protected readonly desk = inject(EditorDesk);
  protected readonly store = inject(EditorStore);
  private readonly api = inject(ApiClient);
  private readonly asks = new RequestSequence();
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** Avisa o pedido em curso de que outro o superou: ele é cancelado. */
  private readonly outdated = new Subject<void>();
  private readonly resultTitle = viewChild<ElementRef<HTMLElement>>('resultTitle');

  protected readonly open = signal(false);
  private readonly tested = signal<Tested | null>(null);
  protected readonly trial = computed(() => this.tested()?.view ?? null);
  protected readonly failure = signal('');
  private readonly testing = signal(false);
  /** Só o que a pessoa mudou: o resto fica com o valor que o servidor dá. */
  protected readonly adjusted = signal<Readonly<Record<string, number | string>>>({});
  /** O valor de partida de cada ajuste, aprendido nas respostas em que ele não foi mudado. */
  private readonly starts = signal<Readonly<Record<string, number | string>>>({});
  /** Os números digitados que ainda não servem. */
  protected readonly wrong = signal<ReadonlySet<string>>(new Set());
  private readonly seed = signal(0);

  /** O motor só roda uma campanha que já passou na conferência. */
  private readonly ready = computed(
    () => !this.store.validating() && this.store.report()?.ok === true,
  );
  protected readonly untouched = computed(() => Object.keys(this.adjusted()).length === 0);
  /** O resultado à vista é de antes da última mudança. */
  protected readonly stale = computed(
    () => this.trial() !== null && (this.testing() || this.store.validating()),
  );
  protected readonly slowlyStale = pendingGate(this.stale, {
    showAfterMs: PENDING_SHOW_AFTER_MS,
    minVisibleMs: 0,
  });
  protected readonly verdict = computed(() => {
    const outcome = this.trial()?.outcome;
    if (!outcome) {
      return null;
    }
    const verdict = VERDICT[outcome.ran];
    return outcome.conditions.length > 0
      ? verdict
      : { ...verdict, why: 'A regra não tem condições: dispara sempre que isso acontece.' };
  });
  /** As outras regras que rodaram, com a posição das da campanha (as do sistema não têm página). */
  protected readonly others = computed(() => {
    const tested = this.tested();
    return (tested?.view.outcome?.others ?? []).map((other) => ({
      ...other,
      again: other.id === tested?.ruleId,
      position: tested?.ruleIds.indexOf(other.id) ?? -1,
    }));
  });
  /** O que o leitor de tela ouve a cada resultado: o veredito e o que mudou, numa região só. */
  protected readonly spoken = computed(() => {
    const trial = this.trial();
    if (this.failure() !== '' || trial === null) {
      return '';
    }
    return (
      trial.problem ?? [`${this.verdict()?.label}.`, ...(trial.outcome?.changes ?? [])].join(' ')
    );
  });

  constructor() {
    effect(() => {
      this.store.campaign();
      this.adjusted();
      this.seed();
      if (this.open() && this.ready()) {
        untracked(() => void this.ask());
      }
    });
  }

  private async ask(): Promise<void> {
    const campaign = this.store.campaign();
    if (campaign === null) {
      return;
    }
    const current = this.asks.begin();
    this.outdated.next();
    const ruleId = this.rule().id;
    const adjust = this.adjusted();
    this.testing.set(true);
    this.failure.set('');
    try {
      const trial = await firstValueFrom(
        this.api
          .editorRuleTrial(campaign, {
            rule_id: ruleId,
            adjust,
            seed: this.seed(),
          })
          .pipe(takeUntil(this.outdated)),
      );
      if (current()) {
        this.tested.set({ view: trial, ruleId, ruleIds: campaign.rules.map((rule) => rule.id) });
        const untouched = trial.knobs.filter((knob) => !(knob.id in adjust));
        this.starts.update((now) => ({
          ...now,
          ...Object.fromEntries(untouched.map((knob) => [knob.id, knob.value])),
        }));
      }
    } catch (error) {
      if (current()) {
        this.failure.set(messageOf(error));
      }
    } finally {
      if (current()) {
        this.testing.set(false);
      }
    }
  }

  /** O valor à vista: o que a pessoa acabou de escolher, sem esperar a resposta. */
  protected valueOf(knob: TrialKnob): number | string {
    const value = this.adjusted()[knob.id] ?? this.starts()[knob.id] ?? knob.value;
    // Outro ajuste pode ter mudado os limites deste: vale o que o servidor vai usar.
    return typeof value === 'number'
      ? Math.min(knob.max ?? value, Math.max(knob.min ?? value, value))
      : value;
  }

  protected byStep(knob: TrialKnob): boolean {
    return (knob.max ?? 0) - (knob.min ?? 0) <= MAX_STEPS;
  }

  protected set(knob: TrialKnob, value: number | string): void {
    this.adjusted.update((now) => ({ ...now, [knob.id]: value }));
  }

  /** Um número digitado só vale inteiro e dentro dos limites; o que ainda não vale fica no campo, com o erro. */
  protected type(knob: TrialKnob, event: Event): void {
    const value = integerOf(event);
    const fits = typeof value === 'number' && value >= (knob.min ?? 0) && value <= (knob.max ?? 0);
    this.mark(knob, !fits);
    if (fits) {
      this.set(knob, value);
    }
  }

  /** Ao sair do campo, o que não vale dá lugar ao valor em uso. */
  protected restore(knob: TrialKnob, event: Event): void {
    if (this.wrong().has(knob.id)) {
      (event.target as HTMLInputElement).value = String(this.valueOf(knob));
      this.mark(knob, false);
    }
  }

  private mark(knob: TrialKnob, wrong: boolean): void {
    this.wrong.update((now) => {
      const next = new Set(now);
      if (wrong) {
        next.add(knob.id);
      } else {
        next.delete(knob.id);
      }
      return next;
    });
  }

  protected reset(): void {
    this.adjusted.set({});
  }

  protected rollAgain(): void {
    this.seed.update((seed) => seed + 1);
  }

  /** O botão tocado some com o erro: o foco vai para o título do resultado. */
  protected retry(): void {
    if (this.ready()) {
      void this.ask(); // senão, o pedido sai sozinho quando a conferência terminar
    }
    const title = this.resultTitle();
    if (title) {
      focusElement(title.nativeElement);
    }
  }

  /** O aviso some com o botão quando a conferência dá certo: o foco vai para o título da parte. */
  protected recheck(): void {
    this.store.recheck();
    this.host.nativeElement.querySelector<HTMLElement>('summary')?.focus();
  }
}
