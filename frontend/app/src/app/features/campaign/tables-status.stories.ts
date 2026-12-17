import { ChangeDetectionStrategy, Component, computed, input, linkedSignal } from '@angular/core';
import type { Meta, StoryObj } from '@storybook/angular-vite';
import { story } from '../../testing/story';
import { CELULAR, DESKTOP } from '../../testing/screen';
import { DvBadge, type BadgeTone } from '../../shared/ui/badge/badge';
import { DvButton } from '../../shared/ui/button/button';
import { DvField } from '../../shared/ui/field/field';
import { DvInput } from '../../shared/ui/field/input';
import { DvIcon, type IconName } from '../../shared/ui/icon/icon';
import { DvRecord } from '../../shared/ui/record/record';

/**
 * Protótipo da lista de mesas em tabs por status (#88, subtarefa de design #131): a lista da campanha (Em jogo,
 * Encerradas, Arquivadas) e a "Minhas mesas" da conta (Em jogo, Encerradas, com a busca por campanha acima). As telas de
 * verdade ainda não mostram isso: aqui a moldura é montada com `dv-record`, `dv-badge` e o botão de hoje, e dados falsos.
 *
 * As tabs são um padrão novo (`dv-tabs`, a entrar na rule 13 quando a implementação existir), então só existem nesta
 * story: `role="tablist"`, uma tab por vez na ordem do Tab (as setas movem e Home e End vão às pontas) e a contagem em
 * cada uma. Em jogo inclui a sala de espera e a pausada; Encerradas, a vencida e a perdida, que ficam como selo na linha
 * (mesa de antes de o servidor guardar o desfecho aparece só como "encerrada"). A tab inicial é Em jogo e, se estiver
 * vazia, Encerradas. A busca só aparece na conta, com mais de 6 mesas.
 */
type Phase = 'lobby' | 'running' | 'paused' | 'ended';
type Ending = 'won' | 'lost' | null;
type TabId = 'live' | 'ended' | 'archived';

interface Row {
  name: string;
  phase: Phase;
  /** Só vale com a fase `ended`; `null` é a mesa antiga, sem desfecho guardado. */
  ending: Ending;
  role: 'host' | 'player';
  /** Quando foi jogada pela última vez, já em texto, e o dia e a hora exatos para nomes repetidos. */
  when: string;
  exact: string;
  /** Lista da campanha: quantos jogadores. Lista da conta: o nome com que a pessoa joga ali. */
  who: string;
  repeated: boolean;
  /** Arquivada: quando saiu do jogo. */
  archivedWhen?: string;
  /** O primeiro da lista da campanha é o "Continuar". */
  primary?: boolean;
}

const PHASE_TEXT: Record<Phase, string> = {
  lobby: 'na sala de espera',
  running: 'em jogo',
  paused: 'pausada',
  ended: 'encerrada',
};
const PHASE_TONE: Record<Phase, BadgeTone> = {
  lobby: 'info',
  running: 'ok',
  paused: 'warn',
  ended: 'neutral',
};

/** O selo que fala da mesa: a fase e, encerrada com desfecho, o desfecho no lugar de "encerrada". */
function seal(row: Row): { label: string; tone: BadgeTone; icon: IconName | null } {
  if (row.phase === 'ended' && row.ending === 'won') {
    return { label: 'vencida', tone: 'ok', icon: 'check' };
  }
  if (row.phase === 'ended' && row.ending === 'lost') {
    return { label: 'perdida', tone: 'danger', icon: 'danger' };
  }
  return { label: PHASE_TEXT[row.phase], tone: PHASE_TONE[row.phase], icon: null };
}

const tabOf = (row: Row): TabId =>
  row.archivedWhen !== undefined ? 'archived' : row.phase === 'ended' ? 'ended' : 'live';

const row = (partial: Partial<Row> & Pick<Row, 'name' | 'phase' | 'when' | 'who'>): Row => ({
  ending: null,
  role: 'host',
  exact: '',
  repeated: false,
  ...partial,
});

const BY_CAMPAIGN: Row[] = [
  row({
    name: 'Mesa de Ana',
    phase: 'running',
    when: 'hoje',
    exact: '17 de dez., 14:20',
    who: '3 jogadores',
    repeated: true,
    primary: true,
  }),
  row({
    name: 'Mesa de Ana',
    phase: 'paused',
    when: 'ontem',
    exact: '16 de dez., 21:05',
    who: '2 jogadores',
    repeated: true,
  }),
  row({
    name: 'Mesa de Bia',
    phase: 'lobby',
    role: 'player',
    when: 'há 3 dias',
    who: '1 jogador',
  }),
  row({
    name: 'Mesa de Ana',
    phase: 'ended',
    ending: 'won',
    when: 'há 5 dias',
    exact: '12 de dez., 22:40',
    who: '3 jogadores',
    repeated: true,
  }),
  row({
    name: 'Mesa de Caio',
    phase: 'ended',
    ending: 'lost',
    role: 'player',
    when: 'há 2 semanas',
    who: '4 jogadores',
  }),
  row({
    name: 'Mesa de Ana',
    phase: 'ended',
    when: 'há 2 meses',
    exact: '9 de out., 18:30',
    who: '2 jogadores',
    repeated: true,
  }),
  row({
    name: 'Mesa de Dora',
    phase: 'ended',
    ending: 'won',
    when: 'há 3 meses',
    who: '3 jogadores',
    archivedWhen: 'ontem',
  }),
  row({
    name: 'Mesa de Caio',
    phase: 'running',
    when: 'há 4 meses',
    who: '2 jogadores',
    archivedWhen: 'há 1 semana',
  }),
];

/** A conta: o nome do registro é a campanha, então duas mesas dela só se distinguem pelo selo, pelo nome e pelo dia. */
const LONG_NAME =
  'A Sombra do Vale: a campanha longa em que o grupo atravessa três reinos antes de voltar à ponte de pedra';

const SHORT_ACCOUNT: Row[] = [
  row({
    name: 'A Sombra do Vale',
    phase: 'running',
    when: 'hoje',
    exact: '17 de dez., 14:20',
    who: 'Lia',
    repeated: true,
  }),
  row({
    name: 'A Sombra do Vale',
    phase: 'ended',
    ending: 'won',
    when: 'há 5 dias',
    exact: '12 de dez., 22:40',
    who: 'Lia',
    repeated: true,
  }),
  row({
    name: 'Mar de Cinzas',
    phase: 'ended',
    ending: 'lost',
    role: 'player',
    when: 'há 2 semanas',
    who: 'Lia (Irmã Vael)',
  }),
  row({
    name: 'Campanha removida',
    phase: 'ended',
    role: 'player',
    when: 'há 2 meses',
    who: 'Lia',
  }),
];

const LONG_ACCOUNT: Row[] = [
  row({ name: LONG_NAME, phase: 'running', when: 'hoje', who: 'Lia' }),
  row({ name: 'Mar de Cinzas', phase: 'paused', when: 'ontem', who: 'Lia', role: 'player' }),
  row({ name: 'O Farol Esquecido', phase: 'lobby', when: 'há 2 dias', who: 'Lia' }),
  ...SHORT_ACCOUNT,
  row({
    name: 'O Farol Esquecido',
    phase: 'ended',
    ending: 'won',
    when: 'há 3 meses',
    who: 'Lia',
  }),
];

@Component({
  selector: 'dv-demo-tables',
  imports: [DvRecord, DvBadge, DvButton, DvField, DvInput, DvIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page dv-stack">
      <header>
        <h1 class="dv-title">{{ screen() === 'campaign' ? 'Mesas' : 'Minhas mesas' }}</h1>
      </header>

      @if (searchable()) {
        <dv-field label="Buscar por campanha">
          <input
            dvInput
            type="search"
            autocomplete="off"
            [value]="query()"
            (input)="query.set(read($event))"
          />
        </dv-field>
      }

      <div class="tabs" role="tablist" aria-label="Mesas por situação">
        @for (t of tabs(); track t.id) {
          <button
            type="button"
            role="tab"
            class="tab"
            [id]="'tab-' + t.id"
            [attr.aria-selected]="t.id === active()"
            [attr.aria-controls]="'painel-' + t.id"
            [attr.tabindex]="t.id === active() ? 0 : -1"
            (click)="active.set(t.id)"
            (keydown)="onKey($event)"
          >
            {{ t.label }} <span class="tab__count">{{ t.count }}</span>
          </button>
        }
      </div>

      <div role="tabpanel" [id]="'painel-' + active()" [attr.aria-labelledby]="'tab-' + active()">
        @if (visible().length > 0) {
          <ul class="dv-records" role="list">
            @for (row of visible(); track $index) {
              <dv-record [name]="row.name">
                <dv-badge dvRecordMeta [tone]="seal(row).tone" [icon]="seal(row).icon">{{
                  seal(row).label
                }}</dv-badge>
                <dv-badge dvRecordMeta [tone]="row.role === 'host' ? 'info' : 'neutral'">{{
                  row.role === 'host' ? 'anfitrião' : 'jogador'
                }}</dv-badge>
                <span dvRecordMeta class="dv-note">{{ meta(row) }}</span>
                @if (active() === 'archived') {
                  <button dvRecordActions dvButton dvSize="sm" type="button">
                    <dv-icon name="scroll" size="sm" />Ver histórico
                  </button>
                }
                @if (active() === 'archived') {
                  <button dvRecordActions dvButton="primary" dvSize="sm" type="button">
                    <dv-icon name="up" size="sm" />Restaurar
                  </button>
                }
                @if (active() !== 'archived') {
                  <a
                    dvRecordActions
                    [dvButton]="screen() === 'campaign' && row.primary ? 'primary' : ''"
                    href="#"
                    >{{ screen() === 'campaign' && row.primary ? 'Continuar' : 'Abrir' }}</a
                  >
                }
              </dv-record>
            }
          </ul>
        } @else {
          <p class="dv-note empty">{{ emptyText() }}</p>
        }
      </div>
    </div>
  `,
  styles: `
    .page {
      padding: var(--dv-space-6) var(--dv-gutter);
    }

    .tabs {
      display: flex;
      gap: var(--dv-space-1);
      border-bottom: var(--dv-border-width-strong) solid var(--dv-bronze-low);
    }

    .tab {
      flex: 0 1 auto;
      min-height: var(--dv-touch);
      padding: 0 var(--dv-space-3);
      border: 0;
      border-bottom: var(--dv-border-width-strong) solid transparent;
      margin-bottom: calc(-1 * var(--dv-border-width-strong));
      background: transparent;
      color: var(--dv-text-muted);
      font: inherit;
      cursor: pointer;
      white-space: nowrap;
    }

    .tab[aria-selected='true'] {
      border-bottom-color: var(--dv-bronze);
      color: var(--dv-text);
    }

    .tab__count {
      color: var(--dv-text-muted);
      font-family: var(--dv-font-note);
      font-size: var(--dv-text-note);
    }

    .empty {
      padding: var(--dv-space-4) 0;
    }
  `,
})
class DemoTables {
  readonly screen = input<'campaign' | 'account'>('campaign');
  /** Conta com muitas mesas: aparece a busca. */
  readonly many = input(false);
  /** A tab com que a story abre (as stories congelam um estado; no catálogo dá para clicar). */
  readonly start = input<TabId | null>(null);
  /** O texto já digitado na busca. */
  readonly search = input('');
  /** Tira as mesas em jogo: a tab Em jogo abre vazia, e Encerradas é a inicial. */
  readonly noLive = input(false);

  protected readonly seal = seal;
  private readonly all = computed(() => {
    const rows =
      this.screen() === 'campaign' ? BY_CAMPAIGN : this.many() ? LONG_ACCOUNT : SHORT_ACCOUNT;
    return this.noLive() ? rows.filter((r) => tabOf(r) !== 'live') : rows;
  });
  protected readonly searchable = computed(() => this.screen() === 'account' && this.many());
  protected readonly query = linkedSignal(() => this.search());

  /** As mesas que a busca deixa passar (só a conta busca), por nome de campanha. */
  private readonly found = computed(() => {
    const q = this.query().trim().toLowerCase();
    return this.searchable() && q !== ''
      ? this.all().filter((r) => r.name.toLowerCase().includes(q))
      : this.all();
  });

  protected readonly tabs = computed(() => {
    const defs: { id: TabId; label: string }[] = [
      { id: 'live', label: 'Em jogo' },
      { id: 'ended', label: 'Encerradas' },
      ...(this.screen() === 'campaign' ? [{ id: 'archived' as const, label: 'Arquivadas' }] : []),
    ];
    return defs.map((d) => ({ ...d, count: this.found().filter((r) => tabOf(r) === d.id).length }));
  });

  /** Em jogo, e Encerradas se ela estiver vazia; `start` manda sobre os dois. */
  protected readonly active = linkedSignal<TabId>(() => {
    const start = this.start();
    if (start !== null) {
      return start;
    }
    return this.all().some((r) => tabOf(r) === 'live') ? 'live' : 'ended';
  });

  protected readonly visible = computed(() =>
    this.found().filter((r) => tabOf(r) === this.active()),
  );

  protected readonly emptyText = computed(() => {
    if (this.query().trim() !== '') {
      return `Nenhuma mesa de campanha com “${this.query().trim()}” em ${this.tabLabel()}.`;
    }
    const texts: Record<TabId, string> = {
      live: 'Nenhuma mesa em jogo. Crie uma ou abra uma das encerradas.',
      ended: 'Nenhuma mesa encerrada ainda.',
      archived: 'Nenhuma mesa arquivada.',
    };
    return texts[this.active()];
  });

  private tabLabel(): string {
    return this.tabs().find((t) => t.id === this.active())?.label ?? '';
  }

  protected read(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  /** Setas movem a tab (com a volta nas pontas); Home e End vão à primeira e à última. O foco acompanha. */
  protected onKey(event: KeyboardEvent): void {
    const ids = this.tabs().map((t) => t.id);
    const at = ids.indexOf(this.active());
    const next =
      event.key === 'ArrowRight'
        ? (at + 1) % ids.length
        : event.key === 'ArrowLeft'
          ? (at - 1 + ids.length) % ids.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? ids.length - 1
              : -1;
    const target = ids[next];
    if (next < 0 || target === undefined) {
      return;
    }
    event.preventDefault();
    this.active.set(target);
    (event.currentTarget as HTMLElement)
      .closest('[role="tablist"]')
      ?.querySelector<HTMLElement>(`#tab-${target}`)
      ?.focus();
  }

  /** A lista da campanha diz quantos jogam; a da conta, como a pessoa joga ali. O dia e a hora exatos só nos nomes repetidos. */
  protected meta(row: Row): string {
    const when = row.repeated ? row.exact : row.when;
    const base =
      this.screen() === 'campaign' ? `${row.who} · ${when}` : `como ${row.who} · ${when}`;
    return row.archivedWhen === undefined ? base : `${base} · arquivada ${row.archivedWhen}`;
  }
}

const IMPORTS = [DemoTables];
const READY = 'dv-record, .empty';

function screen(template: string, globals: typeof DESKTOP | typeof CELULAR): StoryObj {
  const base = story(IMPORTS, template, { ready: READY });
  return { ...base, parameters: { ...base.parameters, layout: 'fullscreen' }, globals };
}

const meta: Meta = { title: 'Telas/Campanha/Mesas com fase e desfecho' };
export default meta;

const campaign = (extra = ''): string => `<dv-demo-tables screen="campaign" ${extra} />`;
const account = (extra = ''): string => `<dv-demo-tables screen="account" ${extra} />`;

/**
 * A lista da campanha na tab Em jogo: sala de espera, em jogo e pausada, com o selo da fase. As duas mesas de Ana se
 * distinguem pelo dia e hora exatos (nome repetido). As contagens das tabs dizem o que há nas outras.
 */
export const EmJogo: StoryObj = screen(campaign(), DESKTOP);
export const EmJogoCelular: StoryObj = screen(campaign(), CELULAR);

/** Encerradas: "vencida" e "perdida" no selo; a de antes de o desfecho ser guardado diz só "encerrada". */
export const Encerradas: StoryObj = screen(campaign('start="ended"'), DESKTOP);
export const EncerradasCelular: StoryObj = screen(campaign('start="ended"'), CELULAR);

/** Arquivadas (só para o anfitrião no servidor): o selo guarda a fase em que a mesa estava, com "Ver histórico" e "Restaurar". */
export const Arquivadas: StoryObj = screen(campaign('start="archived"'), DESKTOP);
export const ArquivadasCelular: StoryObj = screen(campaign('start="archived"'), CELULAR);

/** Sem mesa em jogo: abre em Encerradas (a tab Em jogo mostra 0 e, ao clicar, o texto de vazia). */
export const SemMesaEmJogo: StoryObj = screen(campaign('[noLive]="true"'), DESKTOP);
export const SemMesaEmJogoCelular: StoryObj = screen(campaign('[noLive]="true"'), CELULAR);

/** A conta com poucas mesas: duas tabs, sem busca (ela só aparece a partir de 7 mesas). */
export const ContaCurta: StoryObj = screen(account(), DESKTOP);
export const ContaCurtaCelular: StoryObj = screen(account(), CELULAR);

/** A conta com muitas mesas: a busca por campanha acima das tabs; o nome longo vai para reticências. */
export const ContaLonga: StoryObj = screen(account('[many]="true"'), DESKTOP);
export const ContaLongaCelular: StoryObj = screen(account('[many]="true"'), CELULAR);

/** Uma busca filtra as duas tabs ao mesmo tempo; as contagens mostram onde estão os resultados. */
export const ContaBuscando: StoryObj = screen(account('[many]="true" search="farol"'), DESKTOP);
export const ContaBuscandoCelular: StoryObj = screen(
  account('[many]="true" search="farol"'),
  CELULAR,
);

/** A busca sem resultado na tab aberta: o texto diz o que foi buscado e onde. */
export const ContaSemResultado: StoryObj = screen(account('[many]="true" search="xyz"'), DESKTOP);
export const ContaSemResultadoCelular: StoryObj = screen(
  account('[many]="true" search="xyz"'),
  CELULAR,
);
