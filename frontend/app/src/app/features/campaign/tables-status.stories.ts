import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { Meta, StoryObj } from '@storybook/angular-vite';
import { story } from '../../testing/story';
import { CELULAR, DESKTOP } from '../../testing/screen';
import { DvBadge, type BadgeTone } from '../../shared/ui/badge/badge';
import { DvButton } from '../../shared/ui/button/button';
import { DvIcon, type IconName } from '../../shared/ui/icon/icon';
import { DvRecord } from '../../shared/ui/record/record';

/**
 * Protótipo da lista de mesas com fase e desfecho (#88, subtarefa de design #131): a lista da campanha e a "Minhas
 * mesas" da conta, com o selo da fase em toda linha e, nas encerradas, "vencida" ou "perdida". As telas de verdade
 * ainda não mostram isso: aqui a moldura é montada com `dv-record`, `dv-badge` e o botão de hoje, e dados falsos.
 * Mesa encerrada antes de o servidor guardar o desfecho aparece só como "encerrada".
 */
type Phase = 'lobby' | 'running' | 'paused' | 'ended';
type Ending = 'won' | 'lost' | null;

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

const BY_CAMPAIGN: Row[] = [
  {
    name: 'Mesa de Ana',
    phase: 'running',
    ending: null,
    role: 'host',
    when: 'hoje',
    exact: '17 de dez., 14:20',
    who: '3 jogadores',
    repeated: true,
    primary: true,
  },
  {
    name: 'Mesa de Ana',
    phase: 'paused',
    ending: null,
    role: 'host',
    when: 'ontem',
    exact: '16 de dez., 21:05',
    who: '2 jogadores',
    repeated: true,
  },
  {
    name: 'Mesa de Ana',
    phase: 'ended',
    ending: 'won',
    role: 'host',
    when: 'há 5 dias',
    exact: '12 de dez., 22:40',
    who: '3 jogadores',
    repeated: true,
  },
  {
    name: 'Mesa de Caio',
    phase: 'ended',
    ending: 'lost',
    role: 'player',
    when: 'há 2 semanas',
    exact: '3 de dez., 20:10',
    who: '4 jogadores',
    repeated: false,
  },
  {
    name: 'Mesa de Bia',
    phase: 'lobby',
    ending: null,
    role: 'player',
    when: 'há 3 dias',
    exact: '14 de dez., 19:00',
    who: '1 jogador',
    repeated: false,
  },
];

/** A conta: o nome do registro é a campanha, então duas mesas dela só se distinguem pelo selo, pelo nome e pelo dia. */
const BY_ACCOUNT: Row[] = [
  {
    name: 'A Sombra do Vale',
    phase: 'running',
    ending: null,
    role: 'host',
    when: 'hoje',
    exact: '17 de dez., 14:20',
    who: 'Lia',
    repeated: true,
  },
  {
    name: 'A Sombra do Vale',
    phase: 'ended',
    ending: 'won',
    role: 'host',
    when: 'há 5 dias',
    exact: '12 de dez., 22:40',
    who: 'Lia',
    repeated: true,
  },
  {
    name: 'Mar de Cinzas',
    phase: 'ended',
    ending: 'lost',
    role: 'player',
    when: 'há 2 semanas',
    exact: '3 de dez., 20:10',
    who: 'Lia (Irmã Vael)',
    repeated: false,
  },
  {
    name: 'Campanha removida',
    phase: 'ended',
    ending: null,
    role: 'player',
    when: 'há 2 meses',
    exact: '9 de out., 18:30',
    who: 'Lia',
    repeated: false,
  },
];

const LONG_NAME =
  'A Sombra do Vale: a campanha longa em que o grupo atravessa três reinos antes de voltar à ponte de pedra';

@Component({
  selector: 'dv-demo-tables',
  imports: [DvRecord, DvBadge, DvButton, DvIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page dv-stack">
      <header>
        <h1 class="dv-title">
          {{ screen() === 'campaign' ? 'Mesas' : 'Minhas mesas (' + rows().length + ')' }}
        </h1>
      </header>
      <ul class="dv-records" role="list">
        @for (row of rows(); track $index) {
          <dv-record [name]="row.name">
            <dv-badge dvRecordMeta [tone]="seal(row).tone" [icon]="seal(row).icon">{{
              seal(row).label
            }}</dv-badge>
            <dv-badge dvRecordMeta [tone]="row.role === 'host' ? 'info' : 'neutral'">{{
              row.role === 'host' ? 'anfitrião' : 'jogador'
            }}</dv-badge>
            <span dvRecordMeta class="dv-note">{{ meta(row) }}</span>
            <a
              dvRecordActions
              [dvButton]="screen() === 'campaign' && row.primary ? 'primary' : ''"
              href="#"
              >{{ row.primary ? 'Continuar' : 'Abrir' }}</a
            >
          </dv-record>
        }
      </ul>
    </div>
  `,
  styles: `
    .page {
      padding: var(--dv-space-6) var(--dv-gutter);
    }
  `,
})
class DemoTables {
  readonly screen = input<'campaign' | 'account'>('campaign');
  readonly longName = input(false);
  protected readonly seal = seal;
  protected readonly rows = computed(() => {
    const rows = this.screen() === 'campaign' ? BY_CAMPAIGN : BY_ACCOUNT;
    return this.longName() ? [{ ...rows[0], name: LONG_NAME }, ...rows.slice(1)] : rows;
  });

  /** A lista da campanha diz quantos jogam; a da conta, como a pessoa joga ali. O dia e a hora exatos só nos nomes repetidos. */
  protected meta(row: Row): string {
    const when = row.repeated ? row.exact : row.when;
    return this.screen() === 'campaign' ? `${row.who} · ${when}` : `como ${row.who} · ${when}`;
  }
}

const IMPORTS = [DemoTables];
const READY = 'dv-record';

function screen(template: string, globals: typeof DESKTOP | typeof CELULAR): StoryObj {
  const base = story(IMPORTS, template, { ready: READY });
  return { ...base, parameters: { ...base.parameters, layout: 'fullscreen' }, globals };
}

const meta: Meta = { title: 'Telas/Campanha/Mesas com fase e desfecho' };
export default meta;

/**
 * A lista da campanha: toda mesa com o selo da fase; encerrada diz "vencida" ou "perdida". As três mesas de Ana se
 * distinguem pelo selo e pelo dia e hora exatos (nome repetido); as outras mostram só "ontem", "há 2 semanas".
 */
export const DaCampanha: StoryObj = screen(`<dv-demo-tables screen="campaign" />`, DESKTOP);
export const DaCampanhaCelular: StoryObj = screen(`<dv-demo-tables screen="campaign" />`, CELULAR);

/** A "Minhas mesas" da conta: a campanha, o selo, o papel e "como {nome}" com o dia. Sem desfecho guardado: só "encerrada". */
export const DaConta: StoryObj = screen(`<dv-demo-tables screen="account" />`, DESKTOP);
export const DaContaCelular: StoryObj = screen(`<dv-demo-tables screen="account" />`, CELULAR);

/** Nome comprido na primeira linha: o nome quebra e fica em reticências, e os selos continuam à vista. */
export const NomeLongo: StoryObj = screen(
  `<dv-demo-tables screen="account" [longName]="true" />`,
  DESKTOP,
);
export const NomeLongoCelular: StoryObj = screen(
  `<dv-demo-tables screen="account" [longName]="true" />`,
  CELULAR,
);
