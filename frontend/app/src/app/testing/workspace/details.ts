import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { Resource, Rule, SheetField } from '@contract/api_responses';
import { SHEET_LIMITS, withSheetKind } from '@shared/game/campaign-edit';
import { resourceUsage, type Usage } from '@shared/game/references';
import {
  VISIBILITY,
  boundProblem,
  describeResource,
  hasBoundProblem,
  type Bound,
} from '@shared/game/resource-text';
import { SHEET_KINDS, SHEET_VISIBILITY } from '@shared/game/sheet-text';
import { DvButton } from '@shared/ui/button/button';
import { DvChoice } from '@shared/ui/choice/choice';
import { DvDisclosure } from '@shared/ui/disclosure/disclosure';
import { DvField } from '@shared/ui/field/field';
import { fieldValue, integerOf } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { DvIcon, type IconName } from '@shared/ui/icon/icon';
import { DvNotice } from '@shared/ui/notice/notice';
import { DvSelect } from '@shared/ui/select/select';
import { LinesField } from '../../features/editor/components/lines-field';
import { Desk, GROUPS, type Entry, type Kind } from './desk';

const KIND_OF: Record<Usage['where'], Kind> = {
  regra: 'rule',
  marco: 'beat',
  fato: 'fact',
  npc: 'npc',
};

const LAYOUT = `
  :host,
  .form,
  .panel {
    display: grid;
    align-content: start;
    gap: var(--dv-space-4);
    min-width: 0;
  }
  .form {
    margin: 0;
    padding: 0;
    border: 0;
  }
  .panel {
    align-self: start;
    padding: var(--dv-space-3);
    background: var(--dv-surface-1);
  }
  .panel h3,
  .panel p {
    margin: 0;
  }
  .panel section > dv-select {
    width: 100%;
  }
  .panel section {
    display: grid;
    justify-items: start;
    gap: var(--dv-space-2);
  }
  .two {
    display: grid;
    gap: var(--dv-space-6);
  }
  @media (min-width: 72rem) {
    .two {
      grid-template-columns: minmax(0, 1fr) 20rem;
    }
  }
`;

/**
 * Um recurso inteiro: o que ele é, entre que números anda, quem o vê e, ao lado, como fica na mesa, quem o muda, quem
 * depende dele e quem começa com outro valor. De lá se cria uma regra que reage a ele.
 */
@Component({
  selector: 'dv-demo-resource',
  imports: [DvButton, DvChoice, DvDisclosure, DvField, DvIcon, DvInput, DvNotice, DvSelect],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (resource(); as one) {
      <h2 class="dv-section">{{ one.name || 'Recurso sem nome' }}</h2>
      <div class="two">
        <fieldset class="form" [disabled]="desk.locked()">
          <legend class="dv-visually-hidden">Recurso</legend>
          <dv-field label="Nome">
            <input dvInput data-name [value]="one.name" (input)="patch({ name: text($event) })" />
          </dv-field>
          <dv-field label="Para que serve" hint="Opcional.">
            <textarea
              dvInput
              rows="2"
              [value]="one.description"
              (input)="patch({ description: text($event) })"
            ></textarea>
          </dv-field>
          <div class="bounds">
            @for (bound of bounds; track bound.field) {
              <dv-field
                [label]="bound.label"
                [announce]="false"
                [error]="problem(one, bound.field)"
              >
                <input
                  dvInput
                  type="number"
                  step="1"
                  [value]="one[bound.field]"
                  (input)="setBound(bound.field, $event)"
                />
              </dv-field>
            }
          </div>
          <dv-choice
            legend="Quem vê o valor"
            [options]="visibility"
            [value]="one.visible_to"
            (valueChange)="patch({ visible_to: $event })"
          />
          @if (one.visible_to !== 'all' && readers().length > 0) {
            <dv-notice kind="warn">
              Com o valor escondido, o que está em “Depende dele” dá erro: reagir a ele contaria o
              valor a todos.
            </dv-notice>
          }
          <dv-disclosure label="Avançado">
            <dv-field
              label="Nome nas fórmulas"
              hint="Maiúsculas sem acento. Acompanha o nome até você escrever outro."
            >
              <input dvInput [value]="one.id" readonly />
            </dv-field>
          </dv-disclosure>
          <div>
            <button dvButton="danger" dvSize="sm" type="button" (click)="desk.remove()">
              <dv-icon name="trash" size="sm" />Remover
            </button>
          </div>
        </fieldset>

        <aside class="panel" aria-label="Como o recurso é usado">
          <section>
            <h3 class="dv-note">Como fica</h3>
            @if (broken(one)) {
              <p>Acerte os números para ver como fica.</p>
            } @else {
              <div class="meter" aria-hidden="true">
                <span>{{ one.min }}</span>
                <span class="meter__track"
                  ><span class="meter__fill" [style.width.%]="start()"></span
                ></span>
                <span>{{ one.max }}</span>
              </div>
              <p>{{ describe(one) }}</p>
            }
          </section>
          @for (group of usage(); track group.title) {
            <section>
              <h3 class="dv-note">{{ group.title }}</h3>
              @for (use of group.items; track use.kind + use.id) {
                <button type="button" class="link" (click)="desk.show(use)">
                  <dv-icon [name]="icon(use.kind)" size="sm" /><span>{{ use.label }}</span>
                </button>
              } @empty {
                <p class="none">{{ group.none }}</p>
              }
            </section>
          }
          @if (!desk.locked()) {
            <button
              dvButton
              dvSize="sm"
              type="button"
              [dvBlocked]="one.visible_to !== 'all'"
              [attr.aria-describedby]="one.visible_to !== 'all' ? 'por-que-regra' : null"
              (click)="addRule(one)"
            >
              <dv-icon name="add" size="sm" />Criar regra que reage a ele
            </button>
            @if (one.visible_to !== 'all') {
              <p id="por-que-regra" class="dv-note">Só dá para reagir a um valor que todos veem.</p>
            }
          }
          <section>
            <h3 class="dv-note">NPCs que começam com outro valor</h3>
            @for (npc of special(); track npc.id) {
              <div class="npc">
                <span>{{ npc.name }}</span>
                <input
                  class="dv-input"
                  type="number"
                  step="1"
                  [attr.aria-label]="'Valor inicial de ' + npc.name"
                  [value]="npc.value"
                  [disabled]="desk.locked()"
                  (input)="setStart(npc.id, $event)"
                />
                <button
                  dvButton
                  dvSize="sm"
                  type="button"
                  [disabled]="desk.locked()"
                  [attr.aria-label]="npc.name + ' volta ao padrão'"
                  (click)="setValue(npc.id, null)"
                >
                  <dv-icon name="close" size="sm" />
                </button>
              </div>
            } @empty {
              <p class="none">Todos começam em {{ one.default }}.</p>
            }
            @if (!desk.locked() && usual().length > 0) {
              <dv-select
                label="Dar outro valor a"
                [options]="usual()"
                value=""
                (valueChange)="setValue($event, one.default)"
              />
            }
          </section>
        </aside>
      </div>
    }
  `,
  styles: [
    LAYOUT,
    `
      .bounds {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(6rem, 1fr));
        gap: var(--dv-space-3);
        max-width: var(--dv-measure-table);
      }
      .meter {
        display: flex;
        align-items: center;
        gap: var(--dv-space-2);
        width: 100%;
      }
      .meter__track {
        flex: 1;
        height: var(--dv-space-3);
        border: var(--dv-border-width) solid var(--dv-border-control);
      }
      .meter__fill {
        display: block;
        min-width: var(--dv-pixel);
        height: 100%;
        background: var(--dv-verdigris);
      }
      .none {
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
      .npc {
        display: grid;
        grid-template-columns: minmax(0, 1fr) 5rem auto;
        align-items: center;
        gap: var(--dv-space-2);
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
  ],
})
export class DemoResource {
  protected readonly desk = inject(Desk);
  protected readonly text = fieldValue;
  protected readonly visibility = VISIBILITY;
  protected readonly describe = describeResource;
  protected readonly broken = hasBoundProblem;
  protected readonly problem = boundProblem;
  protected readonly bounds: readonly { field: Bound; label: string }[] = [
    { field: 'min', label: 'Mínimo' },
    { field: 'max', label: 'Máximo' },
    { field: 'default', label: 'Começa em' },
  ];
  protected readonly resource = computed(() =>
    this.desk.campaign().resources.find((r) => r.id === this.desk.open().id),
  );
  /** Onde o valor inicial cai entre o mínimo e o máximo, em porcentagem. */
  protected readonly start = computed(() => {
    const one = this.resource();
    return one ? ((one.default - one.min) / Math.max(1, one.max - one.min)) * 100 : 0;
  });

  private readonly uses = computed(() => {
    const c = this.desk.campaign();
    const lists = { regra: c.rules, marco: c.beats, fato: c.facts, npc: c.npcs };
    const found = resourceUsage(c, this.desk.open().id)
      .filter((use) => use.where !== 'npc')
      .map((use) => ({
        exposes: use.exposes,
        kind: KIND_OF[use.where],
        id: lists[use.where][use.index]?.id ?? '',
        label: use.name,
      }));
    // As ações não entram em `resourceUsage`: aqui, a ação que cita o recurso num passo é quem o muda.
    const actions = c.actions
      .filter((a) => JSON.stringify(a.steps).includes(`"resource":"${this.desk.open().id}"`))
      .map((a) => ({ exposes: false, kind: 'action' as const, id: a.id, label: a.name }));
    return [...found, ...actions];
  });
  /** Quem lê o valor: um gatilho, uma condição ou uma conta. */
  protected readonly readers = computed(() => this.uses().filter((use) => use.exposes));
  protected readonly usage = computed<{ title: string; none: string; items: Entry[] }[]>(() => [
    {
      title: 'Quem o muda',
      none: 'Nada ainda: ele nunca sai do valor inicial.',
      items: this.uses().filter((use) => this.changes(use)),
    },
    {
      title: 'Depende dele',
      none: 'Nada ainda: ele muda, mas nada acontece.',
      items: this.readers(),
    },
  ]);

  /** Uma regra pode ler o valor e mudá-lo: ela aparece nos dois grupos. */
  private changes(use: Entry): boolean {
    if (use.kind === 'action') {
      return true;
    }
    const rule = this.desk.campaign().rules.find((r) => use.kind === 'rule' && r.id === use.id);
    return !!rule?.do.some((e) => 'resource' in e && e.resource === this.desk.open().id);
  }

  private readonly npcs = computed(() =>
    this.desk.campaign().npcs.map((n) => ({
      id: n.id,
      name: n.name,
      value: n.resources[this.desk.open().id],
    })),
  );
  protected readonly special = computed(() => this.npcs().filter((n) => n.value !== undefined));
  protected readonly usual = computed(() =>
    this.npcs()
      .filter((n) => n.value === undefined)
      .map((n) => ({ value: n.id, label: n.name })),
  );

  protected icon(kind: Kind): IconName {
    return [...GROUPS.mundo, ...GROUPS.logica].find((g) => g.kind === kind)?.icon ?? 'info';
  }

  protected patch(patch: Record<string, unknown>): void {
    this.desk.patch('resources', this.desk.open().id, patch);
  }

  protected setBound(field: Bound, event: Event): void {
    const value = integerOf(event);
    if (typeof value === 'number') {
      this.patch({ [field]: value });
    }
  }

  protected setStart(npc: string, event: Event): void {
    const value = integerOf(event);
    if (typeof value === 'number') {
      this.setValue(npc, value);
    }
  }

  /** O valor com que um NPC começa; `null` volta ao padrão do recurso. */
  protected setValue(npc: string, value: number | null): void {
    const id = this.desk.open().id;
    const now = this.desk.campaign().npcs.find((n) => n.id === npc)?.resources ?? {};
    const rest = Object.fromEntries(Object.entries(now).filter(([key]) => key !== id));
    this.desk.patch('npcs', npc, { resources: value === null ? rest : { ...rest, [id]: value } });
  }

  protected addRule(resource: Resource): void {
    const id = this.desk.create('rule', `Quando ${resource.name} mudar`);
    const rule = this.desk.campaign().rules.find((r) => r.id === id);
    if (rule) {
      const on: Rule['on'] = { event: 'resource_changed', resource: resource.id, direction: null };
      this.desk.setRule({ ...rule, on });
      this.desk.show({ kind: 'rule', id });
    }
  }
}

/** Um campo da ficha: o que se pergunta, como se responde e, ao lado, como o jogador o vê ao criar o personagem. */
@Component({
  selector: 'dv-demo-sheet-field',
  imports: [DvButton, DvChoice, DvField, DvIcon, DvInput, DvSelect, LinesField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (field(); as one) {
      <h2 class="dv-section">{{ one.name || 'Campo sem nome' }}</h2>
      <div class="two">
        <fieldset class="form" [disabled]="desk.locked()">
          <legend class="dv-visually-hidden">Campo da ficha</legend>
          <dv-field label="Nome">
            <input dvInput data-name [value]="one.name" (input)="patch({ name: text($event) })" />
          </dv-field>
          <dv-field label="Dica para o jogador" hint="Opcional.">
            <textarea
              dvInput
              rows="2"
              [value]="one.description"
              (input)="patch({ description: text($event) })"
            ></textarea>
          </dv-field>
          <dv-choice
            legend="Tipo"
            [options]="kinds"
            [value]="one.kind"
            (valueChange)="setKind(one, $event)"
          />
          @if (one.kind === 'choice') {
            <dv-lines-field
              label="Opções"
              [lines]="one.options"
              (linesChange)="patch({ options: $event })"
            />
          } @else {
            <dv-field
              label="Tamanho máximo"
              [hint]="'Em caracteres. Vazio vale ' + limits[one.kind] + '.'"
            >
              <input
                dvInput
                type="number"
                min="1"
                [value]="one.max_length ?? ''"
                (input)="setLength($event)"
              />
            </dv-field>
          }
          <dv-choice
            legend="Quem lê o valor"
            [options]="visibility"
            [value]="one.visible_to"
            (valueChange)="patch({ visible_to: $event })"
          />
          <div>
            <button dvButton="danger" dvSize="sm" type="button" (click)="desk.remove()">
              <dv-icon name="trash" size="sm" />Remover
            </button>
          </div>
        </fieldset>
        <aside class="panel" aria-label="Como o jogador vê">
          <h3 class="dv-note">Como o jogador vê</h3>
          @if (one.kind === 'choice') {
            <dv-select [label]="one.name" [hint]="one.description" [options]="options()" />
          } @else if (one.kind === 'note') {
            <dv-field [label]="one.name" [hint]="one.description">
              <textarea dvInput rows="4"></textarea>
            </dv-field>
          } @else {
            <dv-field [label]="one.name" [hint]="one.description">
              <input dvInput />
            </dv-field>
          }
        </aside>
      </div>
    }
  `,
  styles: LAYOUT,
})
export class DemoSheetField {
  protected readonly desk = inject(Desk);
  protected readonly text = fieldValue;
  protected readonly kinds = SHEET_KINDS;
  protected readonly visibility = SHEET_VISIBILITY;
  protected readonly limits = SHEET_LIMITS;
  protected readonly field = computed(() =>
    this.desk.campaign().sheet.find((f) => f.id === this.desk.open().id),
  );
  protected readonly options = computed(() => [
    { value: '', label: 'Escolha…' },
    ...(this.field()?.options ?? []).map((o) => ({ value: o, label: o })),
  ]);

  protected patch(patch: Record<string, unknown>): void {
    this.desk.patch('sheet', this.desk.open().id, patch);
  }
  protected setKind(field: SheetField, kind: string): void {
    this.patch({ ...withSheetKind(field, kind as SheetField['kind']) });
  }
  protected setLength(event: Event): void {
    const value = integerOf(event);
    this.patch({ max_length: typeof value === 'number' && value > 0 ? value : null });
  }
}
