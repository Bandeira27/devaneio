import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import type { Routes } from '@angular/router';
import { plain } from '@shared/game/plain';
import { DvBlank, type BlankOption } from '@shared/ui/blank/blank';
import { DvBlankField } from '@shared/ui/blank/blank-field';
import { DvButton } from '@shared/ui/button/button';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvSuggest, type SuggestOption } from '@shared/ui/suggest/suggest';
import { routes } from '../../../app.routes';
import { RuleTrial } from '../../../features/editor/components/rule-trial/rule-trial';
import { EDITOR_ROUTES } from '../../../features/editor/editor.routes';
import { EditorStore } from '../../../features/editor/editor.store';
import { PEOPLE, statProblem, statsFor, suggestions, wordsOf, type NewLine } from './lines';

const MAX_SUGGESTED = 7;

/**
 * Protótipo (#188) dos tipos novos de condição no "se" de uma regra: fato revelado, item carregado, NPC hostil, marco em qualquer
 * ponto e atributo ou recurso. As lacunas trocam de verdade, e "+ condição" sugere os tipos novos ao escrever. O teste da regra
 * embaixo é o do app, ligado a um servidor de mentira. Nada é gravado, e as linhas não mudam a campanha.
 */
@Component({
  selector: 'dv-demo-conditions-page',
  imports: [DvBlank, DvBlankField, DvButton, DvIcon, DvSuggest, RuleTrial],
  templateUrl: './conditions-page.html',
  styleUrl: './conditions-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DemoConditionsPage {
  readonly start = input<readonly NewLine[]>([]);

  private readonly store = inject(EditorStore);
  protected readonly rule = computed(() => this.store.campaign()?.rules[0]);
  protected readonly lines = linkedSignal(() => [...this.start()]);
  protected readonly adding = signal(false);
  protected readonly words = computed(() => {
    const campaign = this.store.campaign();
    return campaign === null ? null : wordsOf(campaign, this.store.rules());
  });

  protected readonly PEOPLE = PEOPLE;
  protected readonly statsFor = statsFor;
  protected readonly statProblem = statProblem;
  protected readonly REVEALED = this.yesNo(
    'já tiver sido revelado',
    'ainda não tiver sido revelado',
  );
  protected readonly HOSTILE = this.yesNo('estiver hostil', 'não estiver hostil');
  protected readonly BOUNDS: BlankOption[] = [
    { value: 'least', label: 'de pelo menos' },
    { value: 'most', label: 'de no máximo' },
  ];
  /** O ponto do marco e o "não" numa lacuna só: são poucas combinações, e a frase se lê inteira no menu. */
  protected readonly STATES: BlankOption[] = [
    { value: 'active', label: 'estiver em andamento' },
    { value: 'done', label: 'estiver concluído' },
    { value: 'failed', label: 'tiver falhado' },
    { value: 'active:not', label: 'não estiver em andamento' },
    { value: 'done:not', label: 'não estiver concluído' },
    { value: 'failed:not', label: 'não tiver falhado' },
  ];

  protected readonly suggest = computed(() => {
    const words = this.words();
    const all = words === null ? [] : suggestions(words);
    return (query: string): SuggestOption<NewLine>[] => {
      const wanted = plain(query).split(/\s+/).filter(Boolean);
      return all
        .filter(({ label }) => wanted.every((word) => plain(label).includes(word)))
        .slice(0, MAX_SUGGESTED)
        .map(({ label, line }) => ({ label, reason: '', value: line }));
    };
  });

  private yesNo(yes: string, no: string): BlankOption[] {
    return [
      { value: '', label: yes },
      { value: 'not', label: no },
    ];
  }

  protected holders(): BlankOption[] {
    const npcs = this.words()?.npcs ?? [];
    return [...PEOPLE, ...npcs.map((n) => ({ value: `npc:${n.value}`, label: n.label }))];
  }

  protected plural(who: string): boolean {
    return who === 'every' || who === 'notall';
  }

  protected patch(index: number, patch: object): void {
    this.lines.update((lines) =>
      lines.map((line, at) => (at === index ? ({ ...line, ...patch } as NewLine) : line)),
    );
  }

  protected setState(index: number, value: string): void {
    const [state = '', not] = value.split(':');
    this.patch(index, { state, not: not !== undefined });
  }

  protected add(line: NewLine): void {
    this.lines.update((lines) => [...lines, line]);
    this.adding.set(false);
  }

  protected erase(index: number): void {
    this.lines.update((lines) => lines.filter((_, at) => at !== index));
  }
}

/** As rotas do app com a página de uma regra trocada pela do protótipo. */
export function conditionRoutes(start: readonly NewLine[]): Routes {
  const editor: Routes = EDITOR_ROUTES.map((route) => ({
    ...route,
    children: (route.children ?? []).map((child) =>
      child.path === 'regras/:posicao'
        ? { path: child.path, component: DemoConditionsPage, data: { kind: 'rule', start } }
        : child,
    ),
  }));
  const swap = (all: Routes): Routes =>
    all.map((route) =>
      route.path === 'roteiro'
        ? { path: 'roteiro', children: editor }
        : route.children
          ? { ...route, children: swap(route.children) }
          : route,
    );
  return swap(routes);
}
