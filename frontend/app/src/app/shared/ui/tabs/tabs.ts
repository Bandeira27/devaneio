import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  model,
} from '@angular/core';

let nextId = 0;

/** Uma tab: o `id` é o valor do grupo, o `label` o texto e `count` a contagem de itens (some se não vier). */
export interface TabItem {
  id: string;
  label: string;
  count?: number;
}

/**
 * Tabs: separam uma lista em poucas visões e mostram uma por vez (mesas em jogo, encerradas, arquivadas). Quem usa
 * projeta o conteúdo da tab escolhida; o painel (`role="tabpanel"`) é do componente e fica ligado à tab nos dois sentidos.
 *
 * Contrato: entradas `label` (nome do grupo, lido pelo leitor de tela) e `tabs`; `value` de duas vias é o `id` da tab
 * escolhida (quem usa garante que ele existe em `tabs`). Estados: repouso, escolhida (texto claro e filete de bronze, não
 * só a cor), `focus-visible`. Teclado: só a escolhida entra na ordem do Tab; ← e → movem a escolha e o foco, com a volta
 * nas pontas, e Home e End vão à primeira e à última. Papel ARIA: `tablist`, `tab` e `tabpanel`. Sem movimento. Em tela
 * estreita as tabs dividem a largura e o texto quebra, em vez de rolar. A cor é sempre neutra: a cor de status mora nos
 * selos das linhas, e uma tab junta vários status.
 */
@Component({
  selector: 'dv-tabs',
  templateUrl: './tabs.html',
  styleUrl: './tabs.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DvTabs {
  protected readonly uid = `dv-tabs-${nextId++}`;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly label = input.required<string>();
  readonly tabs = input.required<readonly TabItem[]>();
  readonly value = model.required<string>();

  protected select(id: string): void {
    this.value.set(id);
  }

  /** ← e → movem a escolha (com a volta nas pontas); Home e End vão às pontas. O foco acompanha a escolha. */
  protected onKey(event: KeyboardEvent): void {
    const ids = this.tabs().map((tab) => tab.id);
    const at = ids.indexOf(this.value());
    const moves: Record<string, number> = {
      ArrowRight: (at + 1) % ids.length,
      ArrowLeft: (at - 1 + ids.length) % ids.length,
      Home: 0,
      End: ids.length - 1,
    };
    const target = ids[moves[event.key] ?? -1];
    if (target === undefined) {
      return;
    }
    event.preventDefault();
    this.value.set(target);
    this.host.nativeElement.querySelector<HTMLElement>(`#${this.uid}-tab-${target}`)?.focus();
  }
}
