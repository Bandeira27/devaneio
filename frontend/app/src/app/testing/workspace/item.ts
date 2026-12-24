import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { DvButton } from '@shared/ui/button/button';
import { DvChoice } from '@shared/ui/choice/choice';
import { DvDisclosure } from '@shared/ui/disclosure/disclosure';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvSelect } from '@shared/ui/select/select';
import { DvStepper } from '@shared/ui/stepper/stepper';
import type { RuleCondition } from '@shared/game/references';
import { ConditionTree } from '../../features/editor/components/condition-tree';
import { LinesField } from '../../features/editor/components/lines-field';
import { fromTree } from '../../features/editor/components/rule-vocabulary';
import { SYSTEM } from './campaign';
import { Desk, GROUPS, type WorldKind } from './desk';

const NEW = '\u0000novo';

/** Um seletor de item que também cria: a última opção abre o nome ali mesmo, e o item novo já fica escolhido. */
@Component({
  selector: 'dv-demo-pick',
  imports: [DvButton, DvField, DvIcon, DvInput, DvSelect],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dv-select
      [label]="label()"
      [options]="options()"
      [value]="creating() ? new : value()"
      [error]="error()"
      [announce]="false"
      (valueChange)="choose($event)"
    />
    @if (creating()) {
      <div class="new">
        <dv-field [label]="'Nome do novo ' + noun()" hint="O texto dele você escreve depois.">
          <input
            dvInput
            [value]="name()"
            (input)="name.set(text($event))"
            (keydown.enter)="make()"
          />
        </dv-field>
        <div class="new__foot">
          <button dvButton dvSize="sm" type="button" (click)="creating.set(false)">Cancelar</button>
          <button
            dvButton="primary"
            dvSize="sm"
            type="button"
            [disabled]="name().trim() === ''"
            (click)="make()"
          >
            <dv-icon name="add" size="sm" />Criar e escolher
          </button>
        </div>
      </div>
    }
  `,
  styles: `
    :host,
    .new {
      display: grid;
      gap: var(--dv-space-2);
    }
    .new {
      max-width: var(--dv-measure-table);
      padding: var(--dv-space-3);
      border-inline-start: var(--dv-border-width-strong) solid var(--dv-accent);
      background: var(--dv-surface-2);
    }
    .new__foot {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: var(--dv-space-2);
    }
  `,
})
export class DemoPick {
  readonly label = input.required<string>();
  readonly kind = input.required<WorldKind>();
  readonly value = input('');
  readonly error = input('');
  readonly changed = output<string>();

  private readonly desk = inject(Desk);
  protected readonly new = NEW;
  protected readonly text = fieldValue;
  protected readonly name = signal('');
  protected readonly creating = signal(false);
  protected readonly noun = computed(
    () => GROUPS.mundo.find((g) => g.kind === this.kind())?.one ?? 'item',
  );
  protected readonly options = computed(() => [
    { value: '', label: this.kind() === 'faction' ? 'Nenhuma' : 'Nenhum' },
    ...this.desk.entries(this.kind()).map((e) => ({ value: e.id, label: e.label })),
    { value: NEW, label: `+ Criar ${this.noun()}…` },
  ]);

  constructor() {
    if (this.desk.creating() === 'pick') {
      this.creating.set(true);
      this.desk.creating.set(''); // só o primeiro seletor da ficha nasce aberto
    }
  }

  protected choose(value: string): void {
    this.creating.set(value === NEW);
    if (value !== NEW) {
      this.changed.emit(value);
    }
  }

  protected make(): void {
    const name = this.name().trim();
    if (name !== '') {
      this.changed.emit(this.desk.create(this.kind(), name));
      this.creating.set(false);
      this.name.set('');
    }
  }
}

/** A ficha do item aberto: o essencial à vista e o resto em "Avançado". Serve à lista e ao mapa. */
@Component({
  selector: 'dv-demo-item',
  imports: [
    ConditionTree,
    DemoPick,
    DvButton,
    DvChoice,
    DvDisclosure,
    DvField,
    DvIcon,
    DvInput,
    DvSelect,
    DvStepper,
    LinesField,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <fieldset class="form" [disabled]="desk.locked()">
      <legend class="dv-visually-hidden">Ficha</legend>
      @let c = desk.campaign();
      @let id = desk.open().id;
      @switch (desk.open().kind) {
        @case ('campaign') {
          <h2 class="dv-section">Campanha</h2>
          <dv-field label="Título">
            <input dvInput [value]="c.title" (input)="root({ title: text($event) })" />
          </dv-field>
          <dv-field label="Premissa" hint="O que o jogador lê antes de entrar.">
            <textarea
              dvInput
              rows="4"
              [value]="c.premise"
              (input)="root({ premise: text($event) })"
            ></textarea>
          </dv-field>
          <dv-demo-pick
            label="Onde a história começa"
            kind="location"
            [value]="c.start_location_id"
            (changed)="root({ start_location_id: $event })"
          />
        }
        @case ('location') {
          @if (location(); as one) {
            <h2 class="dv-section">{{ one.name || 'Local sem nome' }}</h2>
            <dv-field label="Nome">
              <input
                dvInput
                [value]="one.name"
                (input)="desk.patch('locations', id, { name: text($event) })"
              />
            </dv-field>
            <dv-field label="Descrição" hint="O jogador lê ao chegar. Segredo vai nas notas.">
              <textarea
                dvInput
                rows="4"
                [value]="one.description"
                (input)="desk.patch('locations', id, { description: text($event) })"
              ></textarea>
            </dv-field>
            <dv-lines-field
              label="Notas privadas"
              hint="Só o anfitrião vê. Uma por linha."
              [lines]="one.private_notes"
              (linesChange)="desk.patch('locations', id, { private_notes: $event })"
            />
          }
        }
        @case ('npc') {
          @if (npc(); as one) {
            <h2 class="dv-section">{{ one.name || 'NPC sem nome' }}</h2>
            <dv-field label="Nome">
              <input
                dvInput
                [value]="one.name"
                (input)="desk.patch('npcs', id, { name: text($event) })"
              />
            </dv-field>
            <dv-field label="Descrição" hint="O jogador lê depois de encontrá-lo.">
              <textarea
                dvInput
                rows="3"
                [value]="one.description"
                (input)="desk.patch('npcs', id, { description: text($event) })"
              ></textarea>
            </dv-field>
            <dv-demo-pick
              label="Onde começa"
              kind="location"
              [value]="one.location_id ?? ''"
              [error]="problem()"
              (changed)="desk.patch('npcs', id, { location_id: $event || null })"
            />
            <dv-demo-pick
              label="Facção"
              kind="faction"
              [value]="one.faction_id ?? ''"
              (changed)="desk.patch('npcs', id, { faction_id: $event || null })"
            />
            <dv-lines-field
              label="Notas privadas"
              hint="Só o anfitrião vê. Uma por linha."
              [lines]="one.private_notes"
              (linesChange)="desk.patch('npcs', id, { private_notes: $event })"
            />
          }
        }
        @case ('faction') {
          @if (faction(); as one) {
            <h2 class="dv-section">{{ one.name || 'Facção sem nome' }}</h2>
            <dv-field label="Nome">
              <input
                dvInput
                [value]="one.name"
                (input)="desk.patch('factions', id, { name: text($event) })"
              />
            </dv-field>
            <dv-field label="Descrição">
              <textarea
                dvInput
                rows="3"
                [value]="one.description"
                (input)="desk.patch('factions', id, { description: text($event) })"
              ></textarea>
            </dv-field>
            <dv-lines-field
              label="Metas"
              [lines]="one.goals"
              (linesChange)="desk.patch('factions', id, { goals: $event })"
            />
          }
        }
        @case ('beat') {
          @if (beat(); as one) {
            <h2 class="dv-section">{{ one.title || 'Marco sem título' }}</h2>
            <dv-field label="Título">
              <input
                dvInput
                [value]="one.title"
                (input)="desk.patch('beats', id, { title: text($event) })"
              />
            </dv-field>
            <dv-field label="Descrição">
              <textarea
                dvInput
                rows="2"
                [value]="one.description"
                (input)="desk.patch('beats', id, { description: text($event) })"
              ></textarea>
            </dv-field>
            <div class="when">
              <dv-condition-tree
                label="Começa quando"
                empty="Assim que os marcos anteriores terminarem."
                [conditions]="one.activate_when"
                [vocabulary]="desk.words()"
                [choices]="desk.choices()"
                [ownBeatId]="id"
                (conditionsChange)="when('beats', 'activate_when', $event)"
              />
            </div>
            <div class="when">
              <dv-condition-tree
                label="Termina quando"
                empty="Só o anfitrião conclui."
                [conditions]="one.complete_when"
                [vocabulary]="desk.words()"
                [choices]="desk.choices()"
                [ownBeatId]="id"
                (conditionsChange)="when('beats', 'complete_when', $event)"
              />
            </div>
          }
        }
        @case ('fact') {
          @if (fact(); as one) {
            <h2 class="dv-section">Fato</h2>
            <dv-field label="O que é verdade" hint="Começa privado: só o anfitrião sabe.">
              <textarea
                dvInput
                rows="3"
                [value]="one.text"
                (input)="desk.patch('facts', id, { text: text($event) })"
              ></textarea>
            </dv-field>
            <dv-select
              label="Sobre"
              [options]="subjects()"
              [value]="one.about ?? ''"
              (valueChange)="desk.patch('facts', id, { about: $event || null })"
            />
            <div class="when">
              <dv-condition-tree
                label="O grupo descobre quando"
                empty="Só o anfitrião revela."
                [conditions]="one.reveal_when"
                [vocabulary]="desk.words()"
                [choices]="desk.choices()"
                (conditionsChange)="when('facts', 'reveal_when', $event)"
              />
            </div>
          }
        }
        @case ('lore') {
          @if (lore(); as one) {
            <h2 class="dv-section">{{ one.title || 'Página sem título' }}</h2>
            <dv-field label="Título">
              <input
                dvInput
                [value]="one.title"
                (input)="desk.patch('lore', id, { title: text($event) })"
              />
            </dv-field>
            <dv-field label="Texto" hint="Todo jogador pode ler no Livro.">
              <textarea
                dvInput
                rows="10"
                [value]="one.text"
                (input)="desk.patch('lore', id, { text: text($event) })"
              ></textarea>
            </dv-field>
          }
        }
      }
      @if (desk.open().kind !== 'campaign') {
        <dv-disclosure
          label="Avançado"
          [open]="desk.advanced()"
          (openChange)="desk.advanced.set($event)"
        >
          <div class="form">
            @if (npc(); as one) {
              <dv-stepper
                label="Disposição"
                hint="Quanto mais baixo, mais hostil ao grupo."
                [min]="-10"
                [max]="10"
                [value]="one.disposition"
                (valueChange)="desk.patch('npcs', id, { disposition: $event })"
              />
              <dv-select
                label="Arma"
                [options]="weapons"
                [value]="one.weapon_id ?? ''"
                (valueChange)="desk.patch('npcs', id, { weapon_id: $event || null })"
              />
              <dv-choice
                legend="Cena de morte"
                [options]="deaths"
                [value]="one.death_mark ? 'skull' : 'plain'"
                (valueChange)="desk.patch('npcs', id, { death_mark: $event === 'skull' })"
              />
            }
            <dv-field label="Identificador" hint="Acompanha o nome. Escreva aqui para fixar outro.">
              <input dvInput [value]="id" />
            </dv-field>
          </div>
        </dv-disclosure>
        <div>
          <button dvButton="danger" dvSize="sm" type="button" (click)="desk.remove()">
            <dv-icon name="trash" size="sm" />Remover
          </button>
        </div>
      }
    </fieldset>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .form {
      display: grid;
      gap: var(--dv-space-4);
      min-width: 0;
      margin: 0;
      padding: 0;
      border: 0;
    }
    .when {
      padding: var(--dv-space-3);
      background: var(--dv-surface-2);
    }
  `,
})
export class DemoItem {
  protected readonly desk = inject(Desk);
  protected readonly text = fieldValue;
  protected readonly weapons = [
    { value: '', label: 'Nenhuma' },
    ...SYSTEM.weapons.map((w) => ({ value: w.id, label: w.name })),
  ];
  protected readonly deaths = [
    { value: 'plain', label: 'Comum' },
    { value: 'skull', label: 'Com a caveira' },
  ];

  private find<T extends { id: string }>(kind: string, list: readonly T[]): T | undefined {
    const ref = this.desk.open();
    return ref.kind === kind ? list.find((one) => one.id === ref.id) : undefined;
  }
  protected readonly location = computed(() =>
    this.find('location', this.desk.campaign().locations),
  );
  protected readonly npc = computed(() => this.find('npc', this.desk.campaign().npcs));
  protected readonly faction = computed(() => this.find('faction', this.desk.campaign().factions));
  protected readonly beat = computed(() => this.find('beat', this.desk.campaign().beats));
  protected readonly fact = computed(() => this.find('fact', this.desk.campaign().facts));
  protected readonly lore = computed(() => this.find('lore', this.desk.campaign().lore));

  protected readonly subjects = computed(() => [
    { value: '', label: 'Nada em especial' },
    ...(['location', 'npc', 'faction', 'beat'] as const).flatMap((kind) =>
      this.desk.entries(kind).map((e) => ({ value: e.id, label: e.label })),
    ),
  ]);
  protected readonly problem = computed(() =>
    this.desk.problems().some((p) => p.ref.id === this.desk.open().id)
      ? 'Este local não existe mais: escolha outro ou crie um.'
      : '',
  );

  protected root(patch: Record<string, unknown>): void {
    this.desk.campaign.update((c) => ({ ...c, ...patch }));
  }

  protected when(
    list: 'beats' | 'facts',
    field: 'activate_when' | 'complete_when' | 'reveal_when',
    conditions: readonly RuleCondition[],
  ): void {
    this.desk.patch(list, this.desk.open().id, { [field]: fromTree(conditions) });
  }
}

/** O que se liga ao item aberto, em grupos: cada linha abre o item, e "+ criar" faz nascer um já ligado. */
@Component({
  selector: 'dv-demo-links',
  imports: [DvButton, DvField, DvIcon, DvInput, DvSelect],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (group of desk.links(); track group.title) {
      <section class="group">
        <h3 class="dv-note">{{ group.title }}</h3>
        @if (group.items.length > 0) {
          <ul>
            @for (item of group.items; track item.kind + item.id) {
              <li>
                <button type="button" class="link" (click)="desk.show(item)">
                  <dv-icon [name]="icons[item.kind] ?? 'info'" size="sm" /><span>{{
                    item.label
                  }}</span>
                </button>
              </li>
            }
          </ul>
        } @else {
          <p class="none">Nada ainda.</p>
        }
        @if (group.title === 'Vem depois de' && !desk.locked() && earlier().length > 0) {
          <dv-select
            label="Pôr depois de outro marco"
            [options]="earlier()"
            value=""
            (valueChange)="desk.follow(desk.open().id, $event)"
          />
        }
        @if (group.create && !desk.locked()) {
          @if (group.create === 'location' && others().length > 0) {
            <dv-select
              label="Ligar a um local que já existe"
              [options]="others()"
              value=""
              (valueChange)="desk.join(desk.open().id, $event)"
            />
          }
          @if (adding() === group.title) {
            <dv-field [label]="'Nome: novo ' + group.createLabel">
              <input
                dvInput
                [value]="name()"
                (input)="name.set(text($event))"
                (keydown.enter)="make(group.create)"
              />
            </dv-field>
            <div class="foot">
              <button dvButton dvSize="sm" type="button" (click)="adding.set('')">Cancelar</button>
              <button
                dvButton="primary"
                dvSize="sm"
                type="button"
                [disabled]="name().trim() === ''"
                (click)="make(group.create)"
              >
                Criar
              </button>
            </div>
          } @else {
            <button
              dvButton
              dvSize="sm"
              type="button"
              (click)="name.set(''); adding.set(group.title)"
            >
              <dv-icon name="add" size="sm" />Criar {{ group.createLabel }}
            </button>
          }
        }
      </section>
    } @empty {
      <p class="none">Este item não se liga a outros.</p>
    }
  `,
  styles: `
    :host,
    .group {
      display: grid;
      align-content: start;
      justify-items: start;
      gap: var(--dv-space-2);
    }
    :host {
      gap: var(--dv-space-4);
    }
    .group {
      width: 100%;
    }
    .group > dv-field,
    .group > dv-select {
      width: 100%;
    }
    ul {
      display: grid;
      width: 100%;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .none {
      margin: 0;
      color: var(--dv-text-muted);
    }
    .link {
      display: flex;
      align-items: center;
      gap: var(--dv-space-2);
      width: 100%;
      min-height: var(--dv-control-height);
      padding: var(--dv-space-1);
      border: 0;
      background: transparent;
      color: var(--dv-text);
      font: inherit;
      text-align: start;
      overflow-wrap: anywhere;
      cursor: pointer;
    }
    .link dv-icon {
      flex: none;
      color: var(--dv-text-muted);
    }
    .foot {
      display: flex;
      justify-content: space-between;
      width: 100%;
    }
    @media (hover: hover) {
      .link:hover {
        background: var(--dv-surface-hover);
      }
    }
    @media (pointer: coarse) {
      .link {
        min-height: var(--dv-touch);
      }
    }
  `,
})
export class DemoLinks {
  protected readonly desk = inject(Desk);
  protected readonly text = fieldValue;
  protected readonly adding = signal('');
  protected readonly name = signal('');
  protected readonly icons = Object.fromEntries(
    [...GROUPS.mundo, ...GROUPS.logica].map((g) => [g.kind, g.icon]),
  );
  /** Os locais que ainda não estão ligados ao aberto. */
  protected readonly others = computed(() => {
    const id = this.desk.open().id;
    const near = this.desk.campaign().locations.find((l) => l.id === id)?.connections ?? [];
    return this.desk
      .entries('location')
      .filter((e) => e.id !== id && !near.includes(e.id))
      .map((e) => ({ value: e.id, label: e.label }));
  });

  /** Os marcos que ainda não vêm antes nem dependem do aberto. */
  protected readonly earlier = computed(() => {
    const id = this.desk.open().id;
    const beats = this.desk.campaign().beats;
    const needs = beats.find((b) => b.id === id)?.requires ?? [];
    return beats
      .filter((b) => b.id !== id && !needs.includes(b.id) && !b.requires.includes(id))
      .map((b) => ({ value: b.id, label: b.title }));
  });

  protected make(kind: WorldKind): void {
    if (this.name().trim() !== '') {
      this.desk.createLinked(kind, this.name().trim());
      this.adding.set('');
    }
  }
}
