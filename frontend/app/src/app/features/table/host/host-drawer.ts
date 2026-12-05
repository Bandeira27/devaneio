import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DvButton } from '@shared/ui/button/button';
import { DvIcon } from '@shared/ui/icon/icon';
import { BeatsPanel } from './beats-panel';
import { BookPanel } from './book-panel';
import { CopilotPanel } from './copilot-panel';
import { FactsPanel } from './facts-panel';
import { LifecycleTools } from './lifecycle-tools';
import { TurnTools } from './turn-tools';
import { TableStore } from '../table.store';
import { HostSession } from './host-session';

/**
 * O conteúdo do painel do anfitrião: a partida no topo, sempre à vista, e abaixo uma parte de cada vez (Agora, Trama,
 * Livro), porque o painel é estreito. Mora dentro do painel flutuante (`HostAside`).
 */
@Component({
  selector: 'dv-host-drawer',
  imports: [
    DvButton,
    DvIcon,
    RouterLink,
    BeatsPanel,
    CopilotPanel,
    FactsPanel,
    LifecycleTools,
    TurnTools,
    BookPanel,
  ],
  templateUrl: './host-drawer.html',
  styleUrls: ['./host-lists.css', './host-drawer.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HostDrawer {
  protected readonly store = inject(TableStore);
  /** O painel fecha ao ir para a página do Livro, para não reabrir sozinho quando se voltar à mesa. */
  protected readonly session = inject(HostSession);
  protected readonly sections = [
    { id: 'agora', label: 'Agora' },
    { id: 'trama', label: 'Trama' },
    { id: 'livro', label: 'Livro' },
  ] as const;
  protected readonly section = signal<'agora' | 'trama' | 'livro'>('agora');
}
