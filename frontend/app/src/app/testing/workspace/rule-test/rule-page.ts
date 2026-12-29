import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { Rule } from '@contract/api_responses';
import { DvButton } from '@shared/ui/button/button';
import { DvIcon } from '@shared/ui/icon/icon';
import type { Routes } from '@angular/router';
import { routes } from '../../../app.routes';
import { EditorDesk } from '../../../features/editor/editor-desk';
import { EDITOR_ROUTES } from '../../../features/editor/editor.routes';
import { EditorStore } from '../../../features/editor/editor.store';
import { RuleForm } from '../../../features/editor/items/rule-form';
import { DemoRuleTest, type TestPhase } from './rule-test';
import type { Situation } from './simulate';

/** Como o teste já aparece ao abrir a página. */
export interface RuleTestSetup {
  /** A posição da regra em que a story abre. */
  position?: number;
  open?: boolean;
  phase?: TestPhase;
  adjusted?: Partial<Situation>;
}

/** Protótipo (#172): a página de uma regra, com a ficha de verdade o teste embaixo dela e, no fim, subir, descer e remover. */
@Component({
  selector: 'dv-demo-rule-page',
  imports: [DemoRuleTest, DvButton, DvIcon, RuleForm],
  templateUrl: './rule-page.html',
  styleUrl: './rule-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DemoRulePage {
  /** A posição na lista, do endereço. */
  readonly posicao = input('0');
  readonly setup = input<RuleTestSetup>({});

  protected readonly desk = inject(EditorDesk);
  private readonly store = inject(EditorStore);
  protected readonly position = computed(() => Number(this.posicao()));
  protected readonly rule = computed(() => this.store.campaign()?.rules[this.position()]);
  protected readonly last = computed(() => (this.store.campaign()?.rules.length ?? 0) - 1);
  /** O estado pedido pela story, só na regra em que ela abre; as outras partem do começo da campanha. */
  protected readonly first = computed<RuleTestSetup>(() =>
    this.position() === this.setup().position ? this.setup() : {},
  );

  protected move(delta: -1 | 1): void {
    this.desk.move('rule', this.position(), delta);
  }

  protected remove(rule: Rule): void {
    this.desk.remove('rule', this.position(), rule.id, `A regra "${rule.name}" foi removida.`);
  }
}

/** As rotas com `change` aplicada à do caminho dado, em qualquer profundidade. */
function replacing(all: Routes, path: string, change: Routes[number]): Routes {
  return all.map((route) =>
    route.path === path
      ? change
      : route.children
        ? { ...route, children: replacing(route.children, path, change) }
        : route,
  );
}

/** As rotas do app com a página de uma regra trocada pela do protótipo; o resto do editor é o de verdade. */
export function ruleTestRoutes(setup: RuleTestSetup): Routes {
  const path = 'regras/:posicao';
  const editor = replacing(EDITOR_ROUTES, path, {
    path,
    component: DemoRulePage,
    data: { kind: 'rule', setup },
  });
  return replacing(routes, 'roteiro', { path: 'roteiro', children: editor });
}
