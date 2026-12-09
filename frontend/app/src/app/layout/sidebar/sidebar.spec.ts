import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { buildSidebar, type SidebarInput, type SidebarModel } from './sidebar-nav';
import { DvSidebar } from './sidebar';

const TABLE = 'a'.repeat(16);
const BASE: SidebarInput = {
  url: '/',
  campaigns: [
    { id: 'vale', title: 'A Sombra do Vale' },
    { id: 'mar', title: 'Mar de Cinzas' },
  ],
  editorAvailable: true,
  latestTable: null,
  tableRole: () => null,
};

@Component({
  imports: [DvSidebar],
  template: `<dv-sidebar
    [model]="model()"
    [collapsed]="collapsed()"
    (navigated)="navigated = navigated + 1"
  />`,
})
class Host {
  readonly model = signal<SidebarModel>(buildSidebar(BASE));
  readonly collapsed = signal(false);
  navigated = 0;
}

@Component({ template: '' })
class Blank {}

async function render(
  input: Partial<SidebarInput> = {},
  collapsed = false,
): Promise<{ fixture: ComponentFixture<Host>; root: HTMLElement }> {
  TestBed.configureTestingModule({
    providers: [provideRouter([{ path: '**', component: Blank }])],
  });
  const fixture = TestBed.createComponent(Host);
  await TestBed.inject(Router).navigateByUrl(input.url ?? '/');
  fixture.componentInstance.model.set(buildSidebar({ ...BASE, ...input }));
  fixture.componentInstance.collapsed.set(collapsed);
  await fixture.whenStable();
  return { fixture, root: fixture.nativeElement as HTMLElement };
}

const link = (root: HTMLElement, text: string) =>
  [...root.querySelectorAll('a')].find((a) => a.textContent?.trim() === text) ?? null;
const labels = (root: HTMLElement) =>
  [...root.querySelectorAll('a .item__label')].map((el) => el.textContent?.trim());

describe('DvSidebar', () => {
  it('é uma navegação com nome, e a marca leva ao início', async () => {
    const { root } = await render();
    const nav = root.querySelector('nav');
    expect(nav?.getAttribute('aria-label')).toBe('Navegação principal');
    const brand = nav?.querySelector('a.side__brand');
    expect(brand?.getAttribute('aria-label')).toBe('Devaneio, início');
    expect(brand?.getAttribute('href')).toBe('/');
  });

  it('mostra o início, as campanhas, a campanha nova e a configuração, com os destinos', async () => {
    const { root } = await render();
    expect(labels(root)).toEqual([
      'Campanhas',
      'Conta',
      'A Sombra do Vale',
      'Mar de Cinzas',
      'Nova campanha',
      'Configuração',
    ]);
    expect(link(root, 'A Sombra do Vale')?.getAttribute('href')).toBe('/c/vale');
    expect(link(root, 'Nova campanha')?.getAttribute('href')).toBe('/c/nova/roteiro');
    expect(link(root, 'Configuração')?.getAttribute('href')).toBe('/configuracao');
  });

  it('os grupos têm o nome do título', async () => {
    const { root } = await render();
    for (const group of root.querySelectorAll('[role="group"][aria-labelledby]')) {
      const id = group.getAttribute('aria-labelledby') ?? '';
      expect(root.querySelector(`#${id}`)?.textContent?.trim()).not.toBe('');
    }
    expect(root.querySelector('.side__foot')?.getAttribute('aria-label')).toBe('Configuração');
  });

  describe('a campanha ativa', () => {
    it('abre as partes dela e avisa com aria-expanded; as outras ficam fechadas', async () => {
      const { root } = await render({ url: '/c/vale/mesas' });
      expect(link(root, 'A Sombra do Vale')?.getAttribute('aria-expanded')).toBe('true');
      expect(link(root, 'Mar de Cinzas')?.getAttribute('aria-expanded')).toBe('false');
      expect(link(root, 'Mesas')?.getAttribute('href')).toBe('/c/vale/mesas');
      expect(link(root, 'Regras')?.getAttribute('href')).toBe('/c/vale/roteiro/regras');
      expect(root.querySelectorAll('.parts')).toHaveLength(1);
    });

    it('a campanha ativa também se diz atual (aria-current="true"), aberta ou recolhida', async () => {
      const open = await render({ url: '/c/vale/mesas' });
      expect(link(open.root, 'A Sombra do Vale')?.getAttribute('aria-current')).toBe('true');
      expect(link(open.root, 'Mar de Cinzas')?.hasAttribute('aria-current')).toBe(false);
      TestBed.resetTestingModule();
      const rail = await render({ url: '/c/vale/mesas' }, true);
      expect(link(rail.root, 'A Sombra do Vale')?.getAttribute('aria-current')).toBe('true');
    });

    it('marca o item atual com aria-current, e só ele', async () => {
      const { root } = await render({ url: '/c/vale/roteiro/regras/2' });
      const current = [...root.querySelectorAll('[aria-current="page"]')];
      expect(current.map((el) => el.textContent?.trim())).toEqual(['Regras']);
    });

    it('a visão geral só é a atual na rota exata', async () => {
      const { root } = await render({ url: '/c/vale/mesas' });
      expect(link(root, 'Visão geral')?.getAttribute('aria-current')).toBeNull();
      expect(link(root, 'Mesas')?.getAttribute('aria-current')).toBe('page');
    });

    it('a campanha nova abre só o roteiro', async () => {
      const { root } = await render({ url: '/c/nova/roteiro' });
      expect(link(root, 'Nova campanha')?.getAttribute('aria-expanded')).toBe('true');
      expect(link(root, 'Visão geral')).toBeNull();
      expect(link(root, 'Locais')).not.toBeNull();
    });
  });

  it('dentro da mesa mostra a mesa atual, com o convite só para o anfitrião', async () => {
    const host = await render({ url: `/mesa/${TABLE}`, tableRole: () => 'host' });
    expect(link(host.root, 'Convidar')?.getAttribute('href')).toBe(`/mesa/${TABLE}/convite`);
    expect(link(host.root, 'Mesa')?.getAttribute('aria-current')).toBe('page');
    TestBed.resetTestingModule();
    const player = await render({ url: `/mesa/${TABLE}`, tableRole: () => 'player' });
    expect(link(player.root, 'Convidar')).toBeNull();
    expect(link(player.root, 'Seu personagem')).not.toBeNull();
  });

  it('quem só joga não vê o roteiro, a campanha nova nem a configuração', async () => {
    const { root } = await render({ url: '/c/vale', editorAvailable: false });
    expect(link(root, 'Nova campanha')).toBeNull();
    expect(link(root, 'Configuração')).toBeNull();
    expect(link(root, 'Roteiro')).toBeNull();
    expect(link(root, 'Geral')).toBeNull();
    expect(link(root, 'Mesas')).not.toBeNull();
    expect(root.querySelector('.side__foot')).toBeNull();
  });

  describe('recolhida', () => {
    it('some com o texto da vista, mas o rótulo segue para o leitor de tela', async () => {
      const { root } = await render({}, true);
      const label = link(root, 'A Sombra do Vale')?.querySelector('.item__label');
      expect(label?.classList.contains('dv-visually-hidden')).toBe(true);
      expect(root.querySelector('dv-sidebar')?.classList.contains('sidebar--collapsed')).toBe(true);
      expect(root.querySelector('dv-brand')?.classList.contains('brand--compact')).toBe(true);
    });

    it('não abre as partes da campanha nem diz que está expandida', async () => {
      const { root } = await render({ url: '/c/vale/mesas' }, true);
      expect(root.querySelector('.parts')).toBeNull();
      expect(link(root, 'A Sombra do Vale')?.hasAttribute('aria-expanded')).toBe(false);
      expect(root.querySelector('.item--open')).not.toBeNull(); // a campanha atual ainda se vê
    });

    it('volta a abrir quando deixa de estar recolhida', async () => {
      const { fixture, root } = await render({ url: '/c/vale/mesas' }, true);
      fixture.componentInstance.collapsed.set(false);
      await fixture.whenStable();
      expect(root.querySelector('.parts')).not.toBeNull();
      expect(root.querySelector('dv-sidebar')?.classList.contains('sidebar--collapsed')).toBe(
        false,
      );
    });
  });

  it('avisa quando alguém escolhe um destino, e não por clique em espaço vazio', async () => {
    const { fixture, root } = await render();
    (root.querySelector('.side__body') as HTMLElement).click();
    expect(fixture.componentInstance.navigated).toBe(0);
    link(root, 'Mar de Cinzas')?.click();
    expect(fixture.componentInstance.navigated).toBe(1);
  });

  describe('rolar até o item atual', () => {
    /** A lista tem `room` de altura e o item atual fica em `item` (em coordenadas da janela). */
    async function renderScrolled(item: { top: number; bottom: number }, scrolled = 0) {
      TestBed.configureTestingModule({
        providers: [provideRouter([{ path: '**', component: Blank }])],
      });
      const fixture = TestBed.createComponent(Host);
      await TestBed.inject(Router).navigateByUrl('/c/vale/roteiro');
      const root = fixture.nativeElement as HTMLElement;
      const rect = (top: number, bottom: number) => () => ({ top, bottom }) as DOMRect;
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: HTMLElement,
      ) {
        if (this.classList.contains('side')) {
          return rect(0, 400)();
        }
        return this.getAttribute('aria-current') === 'page'
          ? rect(item.top, item.bottom)()
          : rect(0, 0)();
      });
      await fixture.whenStable();
      (root.querySelector('.side') as HTMLElement).scrollTop = scrolled; // a lista já estava rolada
      fixture.componentInstance.model.set(buildSidebar({ ...BASE, url: '/c/vale/roteiro' }));
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve));
      return root.querySelector('.side') as HTMLElement;
    }

    afterEach(() => vi.restoreAllMocks());

    it('item abaixo da dobra: rola o tanto que falta e nada além', async () => {
      const side = await renderScrolled({ top: 560, bottom: 604 });
      expect(side.scrollTop).toBe(204);
    });

    it('item acima do que se vê: rola de volta', async () => {
      const side = await renderScrolled({ top: -50, bottom: -6 }, 300);
      expect(side.scrollTop).toBe(250);
    });

    it('item já à vista: não mexe', async () => {
      const side = await renderScrolled({ top: 100, bottom: 144 }, 80);
      expect(side.scrollTop).toBe(80);
    });
  });
});
