import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { ApiClient } from '@core/api/api-client';
import type { Npc } from '@contract/api_responses';
import { commaList } from '@shared/game/sheet-text';
import { DvBadge } from '@shared/ui/badge/badge';
import { DvButton } from '@shared/ui/button/button';
import { DvDisclosure } from '@shared/ui/disclosure/disclosure';
import { DvHelp } from '@shared/ui/help/help';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvKeyValue } from '@shared/ui/key-value/key-value';
import { DvStepper } from '@shared/ui/stepper/stepper';
import { firstValueFrom } from 'rxjs';
import { EditorStore } from '../editor.store';
import { RequestSequence } from '../request-sequence';

/** O que o servidor disse da vida do NPC: ainda não chegou, o número, sorteada (a fórmula tem dados) ou sem resposta. */
type Life = { kind: 'loading' } | { kind: 'hp'; hp: number } | { kind: 'drawn' } | { kind: 'off' };

/**
 * Os atributos de um NPC e a vida que o sistema de regras da campanha lhe dá. Cada atributo do sistema é um contador
 * com os limites dele; o NPC guarda só o que difere do padrão (sem mexer, nasce como sempre nasceu). A vida vem do
 * servidor, que é quem avalia a fórmula: a tela a pede de novo a cada mudança dos atributos ou dos recursos de partida.
 */
@Component({
  selector: 'dv-npc-attributes',
  imports: [DvHelp, DvBadge, DvButton, DvDisclosure, DvIcon, DvKeyValue, DvStepper],
  templateUrl: './npc-attributes.html',
  styleUrl: './npc-attributes.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NpcAttributes {
  readonly npc = input.required<Npc>();
  /** Os atributos que diferem do padrão (vazio = todos no padrão). */
  readonly attributesChange = output<Record<string, number>>();

  private readonly store = inject(EditorStore);
  private readonly api = inject(ApiClient);
  private readonly asks = new RequestSequence();
  protected readonly commaList = commaList;
  protected readonly attributes = computed(() => this.store.rules()?.attributes ?? []);
  protected readonly changed = computed(() => Object.keys(this.npc().attributes).length > 0);
  private readonly life = signal<Life>({ kind: 'loading' });

  /** A linha "Vida": o número, com a origem quando o NPC está no padrão do sistema. */
  protected readonly lifeLine = computed(() => {
    const life = this.life();
    switch (life.kind) {
      case 'loading':
        return '…';
      case 'hp':
        return this.changed() ? String(life.hp) : `${life.hp} (padrão do sistema)`;
      case 'drawn':
        return 'sorteada ao criar a mesa';
      default:
        return 'indisponível enquanto a campanha tem erros';
    }
  });

  /**
   * O que muda a vida: os atributos e os recursos de partida do NPC, o sistema, os recursos da campanha (a fórmula
   * pode citá-los) e se a campanha tem erros (o servidor só responde com ela válida). Editar outra coisa não pede nada.
   */
  private readonly key = computed(() =>
    JSON.stringify([
      this.npc().attributes,
      this.npc().resources,
      this.store.rules()?.id ?? null,
      this.store.campaign()?.resources ?? null,
      this.store.errors().length === 0,
    ]),
  );

  constructor() {
    effect(() => {
      this.key();
      untracked(() => void this.ask());
    });
  }

  private async ask(): Promise<void> {
    const campaign = this.store.campaign();
    if (campaign === null || this.store.rules() === null) {
      return;
    }
    const current = this.asks.begin();
    this.life.set({ kind: 'loading' });
    const { attributes, resources } = this.npc();
    try {
      const view = await firstValueFrom(this.api.editorNpcLife(campaign, attributes, resources));
      if (current()) {
        this.life.set(view.max_hp === null ? { kind: 'drawn' } : { kind: 'hp', hp: view.max_hp });
      }
    } catch {
      if (current()) {
        this.life.set({ kind: 'off' });
      }
    }
  }

  protected valueOf(id: string, standard: number): number {
    return this.npc().attributes[id] ?? standard;
  }

  /** Um valor igual ao padrão sai do NPC, para ele continuar a herdar o padrão do sistema. */
  protected set(id: string, standard: number, value: number): void {
    const others = Object.entries(this.npc().attributes).filter(([key]) => key !== id);
    const next = Object.fromEntries(value === standard ? others : [...others, [id, value]]);
    this.attributesChange.emit(next);
  }

  protected restore(): void {
    this.attributesChange.emit({});
  }
}
