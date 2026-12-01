import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { CampaignCatalog } from '@core/catalog/campaign-catalog';
import { NEW_CAMPAIGN } from '@core/catalog/created-campaign';
import { DvButton } from '@shared/ui/button/button';
import { DvEmblem } from '@shared/ui/emblem/emblem';
import { DvIcon } from '@shared/ui/icon/icon';
import { Sheet } from '@shared/ui/sheet/sheet';
import { DvState } from '@shared/ui/state/state';
import { filter, map } from 'rxjs';
import { PLAY, SCRIPT, currentItem, partOf, pathOf, type NavGroup } from './campaign-nav';
import { CampaignNavSheet, type CampaignNavSheetData } from './campaign-nav-sheet';

/**
 * O quadro de uma campanha: o menu das partes dela (a campanha: visão geral e mesas; com o editor ligado, o roteiro em
 * grupos: Roteiro, Mundo, História e Mecânica) e, ao lado, a página escolhida. A campanha nova (`nova`) só tem o roteiro.
 *
 * A partir de 56rem o menu é uma coluna presa na janela (com rolagem própria se for mais alto que ela). Abaixo disso
 * uma barra presa no topo diz em que parte se está ("MECÂNICA · Regras") e abre o menu numa folha do pé da tela.
 * Trocar de parte leva só o conteúdo ao começo dele: o menu fica onde estava. No roteiro o quadro fica mais largo
 * (`--dv-measure-studio`): é formulário, não leitura.
 *
 * Teclado e leitor de tela: o menu é um `<nav>` com nome, o item atual leva `aria-current="page"`, a barra diz a parte
 * atual no nome e abre um diálogo (a folha devolve o foco a ela). Cada página tem o seu próprio `h1`.
 */
@Component({
  selector: 'dv-campaign-shell',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, DvButton, DvEmblem, DvIcon, DvState],
  templateUrl: './campaign-shell.html',
  styleUrl: './campaign-shell.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CampaignShell implements OnInit {
  /** O id da campanha na rota (`/c/:campaignId`), ou `nova`. */
  readonly campaignId = input.required<string>();

  protected readonly catalog = inject(CampaignCatalog);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly router = inject(Router);
  private readonly sheet = inject(Sheet);
  private readonly injector = inject(Injector);
  /** O endereço da página, atualizado a cada navegação. */
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );
  /** A busca da campanha terminou (achando ou não). */
  protected readonly resolved = signal(false);

  protected readonly isNew = computed(() => this.campaignId() === NEW_CAMPAIGN);
  protected readonly campaign = computed(() => this.catalog.find(this.campaignId()));
  /**
   * Não existe essa campanha neste servidor. Enquanto o catálogo é relido (acabou de ser gravada pelo editor) ainda
   * não se sabe, então o quadro segue aberto.
   */
  protected readonly missing = computed(
    () => !this.isNew() && this.campaign() === null && !this.catalog.busy(),
  );
  protected readonly title = computed(() =>
    this.isNew() ? 'Nova campanha' : (this.campaign()?.title ?? 'Campanha'),
  );
  protected readonly groups = computed<NavGroup[]>(() => {
    const groups: NavGroup[] = [];
    if (!this.isNew()) {
      groups.push(PLAY);
    }
    if (this.isNew() || this.catalog.editorAvailable()) {
      groups.push(...SCRIPT);
    }
    return groups;
  });
  /** A parte atual e o grupo dela, para a barra do celular. */
  protected readonly current = computed(() =>
    currentItem(this.groups(), `/c/${this.campaignId()}`, this.url()),
  );
  /** O roteiro usa o quadro largo. */
  protected readonly wide = computed(() => {
    const part = partOf(this.url());
    return part === 'roteiro' || part.startsWith('roteiro/');
  });
  /** O nome da barra do celular: o que ela faz e onde se está ("Aqui: Mecânica, Regras"). */
  protected readonly switchLabel = computed(() => {
    const here = this.current();
    return `Partes da campanha. Aqui: ${here ? `${here.group.title}, ${here.item.label}` : this.title()}`;
  });

  constructor() {
    // Trocar de parte (ou de regra) leva o conteúdo ao começo dele. Mudar só a busca ou a âncora não, nem gravar a
    // campanha nova (o id muda no endereço, a parte continua a mesma).
    let last: string | null = null;
    effect(() => {
      const part = partOf(this.url());
      if (last !== null && part !== last) {
        untracked(() => this.contentToTop());
      }
      last = part;
    });
  }

  async ngOnInit(): Promise<void> {
    await this.catalog.ensure();
    if (!this.isNew() && this.campaign() === null) {
      await this.catalog.load(); // a campanha pode ter acabado de ser gravada pelo editor
    }
    this.resolved.set(true);
  }

  /** Abre o menu numa folha (celular) e vai à parte escolhida; fechar sem escolher não navega. */
  protected async openMenu(): Promise<void> {
    const data: CampaignNavSheetData = {
      groups: this.groups(),
      current: this.current()?.item ?? null,
    };
    const path = await this.sheet.open<string[]>(CampaignNavSheet, {
      label: 'Partes da campanha',
      data,
      injector: this.injector,
    });
    if (path === undefined) {
      return;
    }
    const target = this.router.createUrlTree(['/c', this.campaignId(), ...path]);
    if (this.router.serializeUrl(target) !== pathOf(this.router.url)) {
      // A folha devolveu o foco à barra; solto-o para o quadro levá-lo ao título da página nova, como em toda troca.
      (document.activeElement as HTMLElement | null)?.blur();
    }
    await this.router.navigateByUrl(target);
  }

  /**
   * Leva o conteúdo ao começo dele, e só se a página já tinha passado dali: no computador o menu está preso e não se
   * mexe; no celular o começo fica logo abaixo da barra presa. Sem animação: é a mesma página, e a troca já tem a dela.
   */
  private contentToTop(): void {
    afterNextRender(
      () => {
        const main = this.host.nativeElement.querySelector<HTMLElement>('.campaign__main');
        if (main === null) {
          return;
        }
        const bar = this.host.nativeElement.querySelector<HTMLElement>('.campaign__bar');
        // A barra presa ocupa a altura dela mais o recuo de cima (a faixa do entalhe, em alguns aparelhos).
        const barHeight =
          bar && bar.offsetParent !== null
            ? bar.offsetHeight + (parseFloat(getComputedStyle(bar).top) || 0)
            : 0;
        const top = main.getBoundingClientRect().top + window.scrollY - barHeight;
        if (window.scrollY > top) {
          window.scrollTo({ top: Math.max(0, top) });
        }
      },
      { injector: this.injector },
    );
  }
}
