import { Component, inject, input } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import type { Meta, StoryObj } from '@storybook/angular-vite';
import { story } from '../../testing/story';
import { DvSidebar } from './sidebar';
import { buildSidebar, type SidebarInput } from './sidebar-nav';

const TABLE = 'a'.repeat(16);
const CATALOG = [
  { id: 'vale', title: 'A Sombra do Vale' },
  { id: 'mar', title: 'Mar de Cinzas' },
  { id: 'torre', title: 'A Torre Que Esqueceu o Próprio Nome' },
];

/** A barra com o modelo de um perfil, na altura de uma janela: o que a barra faz com a altura que recebe. */
@Component({
  selector: 'dv-demo-sidebar',
  imports: [DvSidebar],
  // O catálogo não tem roteador configurado: os links só precisam da raiz dele para montar o endereço.
  providers: [{ provide: ActivatedRoute, useFactory: () => inject(Router).routerState.root }],
  template: `
    <div style="height: 38rem; display: inline-block">
      <dv-sidebar [model]="model()" [collapsed]="collapsed()" />
    </div>
  `,
})
class DemoSidebar {
  readonly profile = input.required<'host' | 'player' | 'table' | 'new'>();
  readonly collapsed = input(false);

  protected model() {
    const base: SidebarInput = {
      url: '/c/vale/mesas',
      campaigns: CATALOG,
      editorAvailable: true,
      drafts: 2,
      latestTable: { tableId: TABLE, title: 'Noite no Vale' },
      tableRole: () => 'host',
    };
    switch (this.profile()) {
      case 'player':
        return buildSidebar({ ...base, editorAvailable: false, tableRole: () => 'player' });
      case 'table':
        return buildSidebar({ ...base, url: `/mesa/${TABLE}` });
      case 'new':
        return buildSidebar({ ...base, url: '/c/nova/roteiro' });
      default:
        return buildSidebar(base);
    }
  }
}

const meta: Meta = { title: 'Layout/Barra lateral' };
export default meta;

/** Quem escreve (o editor atende), numa campanha: o roteiro inteiro, a campanha nova e a configuração. */
export const Anfitriao: StoryObj = story([DemoSidebar], `<dv-demo-sidebar profile="host" />`);
/** Quem só joga: campanhas, visão geral e mesas, sem roteiro nem configuração. */
export const SoJogador: StoryObj = story([DemoSidebar], `<dv-demo-sidebar profile="player" />`);
/** Dentro da mesa: a mesa atual, com o convite só para o anfitrião. */
export const MesaAtual: StoryObj = story([DemoSidebar], `<dv-demo-sidebar profile="table" />`);
/** A campanha ainda não gravada: só o roteiro. */
export const CampanhaNova: StoryObj = story([DemoSidebar], `<dv-demo-sidebar profile="new" />`);
/** Recolhida: só os ícones, cada um com tooltip. */
export const Recolhida: StoryObj = story(
  [DemoSidebar],
  `<dv-demo-sidebar profile="host" [collapsed]="true" />`,
);
