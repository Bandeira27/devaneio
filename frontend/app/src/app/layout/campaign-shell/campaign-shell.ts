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
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { CampaignCatalog } from '@core/catalog/campaign-catalog';
import { NEW_CAMPAIGN } from '@core/catalog/created-campaign';
import { DvButton } from '@shared/ui/button/button';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvState } from '@shared/ui/state/state';
import { filter, map } from 'rxjs';
import { partOf } from '../sidebar/campaign-parts';

/**
 * O quadro de uma campanha: a página da parte escolhida (visão geral, mesas ou uma seção do roteiro) e, antes dela, a
 * espera pela campanha. O menu das partes é a barra lateral do app (`layout/sidebar`), não mora aqui. A campanha nova
 * (`nova`) só tem o roteiro. No roteiro o quadro fica mais largo (`--dv-measure-studio`): é formulário, não leitura.
 *
 * Trocar de parte leva o conteúdo ao começo dele, e só se a página já tinha passado dali; mudar só a busca ou a âncora
 * não, nem gravar a campanha nova (o id muda no endereço, a parte continua a mesma). Cada página tem o seu próprio `h1`.
 */
@Component({
  selector: 'dv-campaign-shell',
  imports: [RouterLink, RouterOutlet, DvButton, DvIcon, DvState],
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
  /** O roteiro usa o quadro largo. */
  protected readonly wide = computed(() => {
    const part = partOf(this.url());
    return part === 'roteiro' || part.startsWith('roteiro/');
  });

  constructor() {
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

  /**
   * Leva o conteúdo ao começo dele, e só se a página já tinha passado dali. Sem animação: é a mesma página, e a troca
   * já tem a dela.
   */
  private contentToTop(): void {
    afterNextRender(
      () => {
        const main = this.host.nativeElement.querySelector<HTMLElement>('.campaign__main');
        if (main === null) {
          return;
        }
        const top = main.getBoundingClientRect().top + window.scrollY;
        if (window.scrollY > top) {
          window.scrollTo({ top: Math.max(0, top) });
        }
      },
      { injector: this.injector },
    );
  }
}
