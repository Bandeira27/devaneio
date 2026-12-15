import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  signal,
  type AfterViewInit,
} from '@angular/core';
import type { Meta, StoryObj } from '@storybook/angular-vite';
import { story } from '../../../../testing/story';
import { CELULAR, DESKTOP } from '../../../../testing/screen';
import { DvBadge } from '../../../../shared/ui/badge/badge';
import { DvButton } from '../../../../shared/ui/button/button';
import { DvChoice } from '../../../../shared/ui/choice/choice';
import { DvIcon } from '../../../../shared/ui/icon/icon';
import { DvNotice } from '../../../../shared/ui/notice/notice';
import { SHEET_DATA, Sheet, SheetRef } from '../../../../shared/ui/sheet/sheet';
import { DvSheetFoot } from '../../../../shared/ui/sheet/sheet-foot';
import { DvSheetHead } from '../../../../shared/ui/sheet/sheet-head';

/**
 * Protótipo das ações próprias do autor na mesa (#53, desenho em docs/desenho-acoes.md): o painel de ações, a folha
 * "Usar uma ação", o bloqueio com motivo, o resultado e a vista do anfitrião. A tela ainda não existe: a story monta
 * tudo com os componentes de hoje (a folha é a de verdade) e dados falsos.
 */
type SheetStage = 'choose' | 'no-target' | 'host';

const PLAYER_ACTIONS = [
  {
    value: 'lancar-feitico',
    label: 'Lançar feitiço',
    detail:
      'Testa Saber (normal); se passar, causa 2d6 de dano ao alvo; se falhar, perde 1 de Mana.',
  },
  {
    value: 'intimidar',
    label: 'Intimidar',
    detail: 'Testa Intimidar (normal) contra o alvo; se passar, o humor dele cai 1.',
  },
];
const READ_ACTIONS = [
  {
    value: 'sentir-a-sombra',
    label: 'Sentir a sombra',
    detail: 'Mostra o Estresse e a Corrupção do grupo.',
  },
];
const HOST_ACTIONS = [
  { value: 'punir', label: 'Punir o grupo', detail: 'Cada personagem sofre 1d4 de dano.' },
  { value: 'consolar', label: 'Consolar o grupo', detail: 'Cada personagem recupera 1d4 de vida.' },
];
const TARGETS = [
  { value: 'bram', label: 'Bram', detail: 'ferreiro · humor neutro' },
  { value: 'vael', label: 'Irmão Vael', detail: 'sacerdote · hostil' },
];

/** O conteúdo da folha "Usar uma ação", no estado pedido. */
@Component({
  selector: 'dv-demo-use-action-sheet',
  imports: [DvSheetHead, DvSheetFoot, DvButton, DvChoice],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dv-sheet-head [title]="stage === 'host' ? 'Usar uma ação do anfitrião' : 'Usar uma ação'" />
    <form class="dv-stack" (submit)="$event.preventDefault(); ref.close()">
      @if (stage === 'host') {
        <dv-choice legend="Ação" [options]="hostActions" [(value)]="action" />
        <p class="dv-note">Não gasta a ação de ninguém. Só você vê esta lista.</p>
      } @else if (stage === 'no-target') {
        <dv-choice legend="Ação" [options]="readActions" [(value)]="action" />
        <p class="dv-note">Só consulta: não gasta a sua ação nem muda a partida.</p>
      } @else {
        <dv-choice legend="Ação" [options]="playerActions" [(value)]="action" />
        <dv-choice legend="Alvo" [options]="targets" [(value)]="target" />
        <p class="dv-note">Gasta a sua ação.</p>
      }
      <dv-sheet-foot>
        <button dvButton type="button" (click)="ref.close()">Cancelar</button>
        <button dvButton="primary" type="submit">{{ submit() }}</button>
      </dv-sheet-foot>
    </form>
  `,
})
class DemoUseActionSheet {
  protected readonly ref = inject(SheetRef);
  protected readonly stage = (inject(SHEET_DATA) as { stage: SheetStage }).stage;
  protected readonly playerActions = PLAYER_ACTIONS;
  protected readonly readActions = READ_ACTIONS;
  protected readonly hostActions = HOST_ACTIONS;
  protected readonly targets = TARGETS;
  protected action =
    this.stage === 'host'
      ? 'punir'
      : this.stage === 'no-target'
        ? 'sentir-a-sombra'
        : 'lancar-feitico';
  protected target = 'vael';

  protected submit(): string {
    if (this.stage === 'host') return 'Punir o grupo';
    if (this.stage === 'no-target') return 'Sentir a sombra';
    return 'Lançar feitiço em Irmão Vael';
  }
}

/** Abre a folha assim que aparece: é o estado real da folha (foco, aria, posição). */
@Component({ selector: 'dv-demo-use-action-open', template: '' })
class DemoUseActionOpen implements AfterViewInit {
  private readonly sheet = inject(Sheet);
  readonly stage = input<SheetStage>('choose');

  ngAfterViewInit(): void {
    void this.sheet.open(DemoUseActionSheet, {
      label: 'Usar uma ação',
      data: { stage: this.stage() },
    });
  }
}

/** O painel de ações da mesa com o grupo novo "Ações do sistema", e o que muda quando a vez já foi gasta. */
@Component({
  selector: 'dv-demo-action-dock',
  imports: [DvButton, DvIcon, DvBadge],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="dock dv-card" aria-label="Ações">
      @if (blocked()) {
        <p id="dock-reason" class="dv-note">
          Você já agiu neste turno. As ações voltam quando o turno fechar.
        </p>
      }
      <div class="dock__row">
        <button
          dvButton
          [dvBlocked]="blocked()"
          type="button"
          aria-controls="dock-menu"
          [attr.aria-describedby]="blocked() ? 'dock-reason' : null"
          [attr.aria-expanded]="open() && !blocked()"
          (click)="open.set(!open())"
        >
          <dv-icon name="menu" size="sm" />Ações
          <dv-icon [name]="open() && !blocked() ? 'up' : 'down'" size="sm" />
        </button>
      </div>
      @if (open() && !blocked()) {
        <ul id="dock-menu" class="menu" role="list">
          <li>
            <button dvButton type="button"><dv-icon name="go" size="sm" />Ir para</button>
          </li>
          <li>
            <button dvButton type="button"><dv-icon name="check" size="sm" />Testar</button>
          </li>
          <li>
            <button dvButton type="button"><dv-icon name="attack" size="sm" />Atacar</button>
          </li>
          <li>
            <button dvButton type="button"><dv-icon name="talk" size="sm" />Falar</button>
          </li>
          <li class="menu__group dv-note">Ações deste sistema</li>
          <li>
            <button dvButton type="button">
              <dv-icon name="scroll" size="sm" />Usar uma ação
              <dv-badge tone="info">3</dv-badge>
            </button>
          </li>
        </ul>
      }
    </section>
  `,
  styles: `
    .dock {
      display: grid;
      gap: var(--dv-space-2);
    }
    .dock p {
      margin: 0;
    }
    .menu {
      display: grid;
      gap: var(--dv-space-2);
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .menu__group {
      padding-top: var(--dv-space-2);
      border-top: var(--dv-border-width) solid var(--dv-line);
    }
  `,
})
class DemoActionDock {
  readonly blocked = input(false);
  protected readonly open = signal(true);
}

/** O resultado de uma ação no feed: o teste, o efeito e o aviso. */
@Component({
  selector: 'dv-demo-action-result',
  imports: [DvNotice],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="dv-card dv-stack" aria-label="História">
      <p class="dv-lede">Mira ergue as mãos e a sombra recua, rachando a pedra do altar.</p>
      <p class="line dv-note">
        [Mira usou Lançar feitiço em Irmão Vael] Teste de Saber: 14 contra 12, sucesso.
      </p>
      <p class="line dv-note">[Irmão Vael sofreu 7 de dano: 11 → 4.]</p>
      <dv-notice kind="ok">Lançar feitiço funcionou: Irmão Vael perdeu 7 pontos de vida.</dv-notice>
    </section>
  `,
  styles: `
    .line {
      margin: 0;
    }
  `,
})
class DemoActionResult {}

const meta: Meta = { title: 'Telas/Mesa/Ações' };
export default meta;

function sheet(stage: SheetStage, globals: typeof DESKTOP | typeof CELULAR): StoryObj {
  return {
    ...story([DemoUseActionOpen], `<dv-demo-use-action-open stage="${stage}" />`),
    globals,
  };
}

function plain(
  imports: Parameters<typeof story>[0],
  template: string,
  globals: typeof DESKTOP | typeof CELULAR,
): StoryObj {
  return { ...story(imports, template), globals };
}

/** O painel de ações com o item novo "Usar uma ação" e quantas há. */
export const PainelDeAcoes: StoryObj = plain([DemoActionDock], '<dv-demo-action-dock />', DESKTOP);
export const PainelDeAcoesCelular: StoryObj = plain(
  [DemoActionDock],
  '<dv-demo-action-dock />',
  CELULAR,
);

/** A folha: a ação com a frase do que ela faz, o alvo e o aviso de que gasta a vez. */
export const FolhaComAlvo: StoryObj = sheet('choose', DESKTOP);
export const FolhaComAlvoCelular: StoryObj = sheet('choose', CELULAR);

/** Uma ação de leitura: sem alvo e sem gastar a vez. */
export const FolhaDeLeitura: StoryObj = sheet('no-target', DESKTOP);
export const FolhaDeLeituraCelular: StoryObj = sheet('no-target', CELULAR);

/** Já agiu neste turno: o botão fica bloqueado e o motivo está ligado a ele. */
export const Bloqueada: StoryObj = plain(
  [DemoActionDock],
  '<dv-demo-action-dock [blocked]="true" />',
  DESKTOP,
);
export const BloqueadaCelular: StoryObj = plain(
  [DemoActionDock],
  '<dv-demo-action-dock [blocked]="true" />',
  CELULAR,
);

/** O resultado: o texto do mestre, a linha mecânica de cada passo e o aviso. */
export const Resultado: StoryObj = plain([DemoActionResult], '<dv-demo-action-result />', DESKTOP);
export const ResultadoCelular: StoryObj = plain(
  [DemoActionResult],
  '<dv-demo-action-result />',
  CELULAR,
);

/** A vista do anfitrião: as ações dele numa folha à parte, sem gastar a vez de ninguém. */
export const DoAnfitriao: StoryObj = sheet('host', DESKTOP);
export const DoAnfitriaoCelular: StoryObj = sheet('host', CELULAR);
