import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { Title } from '@angular/platform-browser';
import { Router, RouterLink } from '@angular/router';
import { DvButton } from '@shared/ui/button/button';
import { DvDisclosure } from '@shared/ui/disclosure/disclosure';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvNotice } from '@shared/ui/notice/notice';
import { DvPlayClock } from '@shared/ui/play-clock/play-clock';
import { DvState } from '@shared/ui/state/state';
import { focusElement, isFocusFree } from '@shared/ui/focus';
import { mediaMatches } from '@shared/ui/media';
import { connectionBlockOf } from '../../table.derived';
import { publishRailHeights, publishSituationHeight } from './dock-height';
import { ActionDock } from '../../components/action-dock/action-dock';
import { CharacterCard } from '../../components/character-card/character-card';
import { ChatDock } from '../../components/chat-dock/chat-dock';
import { ConnectionBadge } from '../../components/connection-badge/connection-badge';
import { FallLayer } from '../../components/fall-layer/fall-layer';
import { FeedList } from '../../components/feed-list/feed-list';
import { Lobby } from '../../components/lobby/lobby';
import { OutcomeCard } from '../../components/outcome-card/outcome-card';
import { PartyStrip } from '../../components/party-strip/party-strip';
import { SceneCard } from '../../components/scene-card/scene-card';
import { BookAside } from '../../components/book-aside/book-aside';
import { HostAside } from '../../host/host-aside';
import { HostSession } from '../../host/host-session';
import { TableStore } from '../../table.store';

/** Tela da mesa: cena, grupo, feed ao vivo e as ações. */
@Component({
  selector: 'dv-table-page',
  imports: [
    BookAside,
    CharacterCard,
    ChatDock,
    RouterLink,
    DvButton,
    DvDisclosure,
    DvIcon,
    DvNotice,
    DvState,
    ActionDock,
    FallLayer,
    ConnectionBadge,
    DvPlayClock,
    FeedList,
    HostAside,
    Lobby,
    OutcomeCard,
    PartyStrip,
    SceneCard,
  ],
  templateUrl: './table-page.html',
  styleUrl: './table-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TablePage {
  readonly tableId = input.required<string>();

  protected readonly store = inject(TableStore);
  protected readonly session = inject(HostSession);

  private readonly documentTitle = inject(Title);
  private readonly feed = viewChild(FeedList);
  private lastSceneName: string | undefined;
  /** O nome da cena: o `computed` só avisa quando o texto muda, não a cada leitura nova da mesa. */
  private readonly sceneName = computed(() => this.store.shownScene()?.name);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly router = inject(Router);
  private readonly story = viewChild<ElementRef<HTMLElement>>('story');
  private readonly actions = viewChild(ActionDock);
  private readonly dock = viewChild<ElementRef<HTMLElement>>('dock');
  private readonly side = viewChild<ElementRef<HTMLElement>>('side');
  private readonly situation = viewChild<ElementRef<HTMLElement>>('situation');
  /** O aviso de conexão perdida (o mesmo texto que bloqueia as ações), ou `''`. */
  protected readonly connectionNotice = computed(() => {
    const status = this.store.liveStatus();
    return status === 'expired' || status === 'gone' ? connectionBlockOf(status) : '';
  });
  /** Avisa o leitor de tela que a resposta do copiloto chegou quando a barra está fechada e ele não a ouviria. */
  protected readonly copilotAlert = computed(() =>
    !this.session.open() && this.session.copilot.answer() ? 'A resposta do copiloto chegou.' : '',
  );
  /** A janela é estreita a ponto de o painel do anfitrião cobrir quase tudo: o que fica atrás dele não deve receber foco. */
  protected readonly narrow = mediaMatches('(max-width: 47.99rem)');
  /** A ficha do painel da mesa larga está aberta? Só vale na sessão: ao reabrir a mesa ela volta aberta. */
  protected readonly mineOpen = signal(true);

  constructor() {
    effect(() => {
      // O personagem é passo obrigatório de quem foi convidado: na sala sem ele, o caminho o leva ao passo que falta.
      // O anfitrião não é levado: seguir sem personagem é escolha dele.
      if (
        this.store.state() === 'ready' &&
        this.store.phase() === 'lobby' &&
        !this.store.isHost() &&
        !this.store.character()
      ) {
        void this.router.navigate(['/mesa', this.tableId(), 'personagem'], { replaceUrl: true });
      }
    });
    effect(() => {
      // A rota antiga do painel pede a barra aberta; só o anfitrião tem barra.
      if (this.session.requested() && this.store.state() === 'ready') {
        this.session.requested.set(false);
        if (this.store.isHost()) {
          this.showHost();
        }
      }
    });
    publishSituationHeight(this.situation);
    publishRailHeights(this.side, this.dock);
    effect(() => {
      // Cada estado tem o seu `h1`: quando o da abertura some (o foco estava nele), o foco passa ao da tela nova.
      this.store.state();
      afterNextRender(() => this.refocusHeading(), { injector: this.injector });
    });
    effect(() => {
      // Só quando o NOME da cena muda (foi-se por uma saída): o botão tocado, que ganhou o foco de volta ao fechar a
      // folha, deixou de existir; se o foco se perdeu, ele passa à história. Evento novo na mesma cena não mexe no foco.
      const name = this.sceneName();
      const previous = this.lastSceneName;
      this.lastSceneName = name;
      if (previous === undefined || name === undefined || name === previous) {
        return; // a primeira cena (ao abrir a mesa) e a mesma cena não roubam o foco
      }
      afterNextRender(
        () => {
          const story = this.story()?.nativeElement;
          if (story && isFocusFree()) {
            focusElement(story);
          }
        },
        { injector: this.injector },
      );
    });
    effect(() => {
      const campaign = this.store.title();
      if (campaign) {
        this.documentTitle.setTitle(`${campaign} · Devaneio`);
      }
    });
  }

  /** Abre ou fecha o painel do anfitrião (flutua sobre a mesa); ao abrir, o foco vai para o título dele. */
  protected toggleHost(): void {
    if (this.session.open()) {
      this.session.open.set(false);
    } else {
      this.showHost();
    }
  }

  private showHost(): void {
    if (this.session.open()) {
      return;
    }
    this.session.open.set(true);
    this.focusAfterRender('.host-aside__title');
  }

  /** Fecha o painel (do anfitrião ou o Livro) e devolve o foco ao botão que o abriu. */
  protected closeHost(): void {
    this.session.open.set(false);
    this.focusAfterRender(this.store.isHost() ? '.table__host' : '.table__book', '.table__back');
  }

  /** Foca o primeiro seletor que existir (o segundo cobre o botão ter sumido, como na sala de espera). */
  private focusAfterRender(...selectors: string[]): void {
    afterNextRender(
      () => {
        for (const selector of selectors) {
          const target = this.host.nativeElement.querySelector<HTMLElement>(selector);
          if (target) {
            target.focus();
            return;
          }
        }
      },
      { injector: this.injector },
    );
  }

  private refocusHeading(): void {
    const heading = this.host.nativeElement.querySelector('h1');
    if (heading && isFocusFree()) {
      focusElement(heading);
    }
  }

  /** O link "Pular para as ações": com rota por hash, `href="#..."` navegaria, então o foco é movido à mão. */
  protected skipToActions(event: Event): void {
    event.preventDefault();
    this.actions()?.focusActions();
  }
}
