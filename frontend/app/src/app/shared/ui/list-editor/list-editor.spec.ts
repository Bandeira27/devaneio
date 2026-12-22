import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DvListEditor, type ListMove } from './list-editor';
import { byRole } from '../../../testing/query';

const addButton = (el: HTMLElement) => byRole(el, 'button', /^Acrescentar /) as HTMLButtonElement;

@Component({
  imports: [DvListEditor],
  template: `
    <dv-list-editor
      noun="local"
      empty="Sem locais."
      [items]="items()"
      [nameOf]="nameOf"
      [max]="max()"
      (add)="adds = adds + 1"
      (remove)="removed.push($event)"
      (move)="moved.push($event)"
    >
      <ng-template let-item let-index="index">
        <span class="item-form" [attr.data-index]="index">{{ item }}</span>
      </ng-template>
    </dv-list-editor>
  `,
})
class Host {
  readonly items = signal<string[]>(['Vila', 'Floresta', 'Ruínas']);
  readonly max = signal<number | null>(null);
  nameOf = (item: string): string => item;
  adds = 0;
  removed: number[] = [];
  moved: ListMove[] = [];
}

describe('DvListEditor', () => {
  async function render() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const button = (label: string) =>
      el.querySelector<HTMLButtonElement>(`button[aria-label^="${label}"]`) as HTMLButtonElement;
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
    };
    return { fixture, el, button, settle, host: fixture.componentInstance };
  }

  it('lista os itens recolhidos, com o nome no título e o formulário projetado com o item e a posição', async () => {
    const { el } = await render();
    const titles = Array.from(el.querySelectorAll('summary')).map((s) => s.textContent?.trim());
    expect(titles).toEqual(['Vila', 'Floresta', 'Ruínas']);
    expect(el.querySelectorAll('details[open]').length).toBe(0);
    const second = el.querySelectorAll('.item-form')[1] as HTMLElement;
    expect(second.textContent).toBe('Floresta');
    expect(second.getAttribute('data-index')).toBe('1');
  });

  it('os botões levam o nome do item e só avisam o pai', async () => {
    const { button, host } = await render();
    button('Remover Floresta').click();
    button('Descer Vila').click();
    button('Subir Ruínas').click();
    expect(host.removed).toEqual([1]);
    expect(host.moved).toEqual([
      { index: 0, delta: 1 },
      { index: 2, delta: -1 },
    ]);
    expect(host.items().length).toBe(3); // quem muda a lista é o pai
  });

  it('subir o primeiro e descer o último ficam bloqueados', async () => {
    const { button } = await render();
    expect(button('Subir Vila').getAttribute('aria-disabled')).toBe('true');
    expect(button('Descer Ruínas').getAttribute('aria-disabled')).toBe('true');
    expect(button('Subir Floresta').getAttribute('aria-disabled')).toBeNull();
  });

  it('acrescentar avisa o pai e o item novo abre sozinho', async () => {
    const { el, settle, host } = await render();
    addButton(el).click();
    expect(host.adds).toBe(1);
    host.items.update((list) => [...list, 'Novo local']);
    await settle();
    const open = Array.from(el.querySelectorAll('details')).map((d) => d.open);
    expect(open).toEqual([false, false, false, true]);
  });

  it('o botão de acrescentar diz o que acrescenta; sem itens mostra o vazio', async () => {
    const { el, settle, host } = await render();
    expect(addButton(el).textContent).toContain('Acrescentar local');
    host.items.set([]);
    await settle();
    expect(el.textContent).toContain('Sem locais.');
    expect(el.querySelector('ul')).toBeNull();
  });

  it('depois de remover, o foco vai ao botão de acrescentar', async () => {
    const { el, settle, host } = await render();
    const add = addButton(el);
    document.body.append(el);
    host.items.update((list) => list.filter((_, i) => i !== 1));
    await settle();
    await new Promise((resolve) => setTimeout(resolve));
    expect(document.activeElement).toBe(add);
    el.remove();
  });

  it('os botões dizem a posição ("Remover Floresta (2 de 3)") para nomes repetidos não se confundirem', async () => {
    const { el } = await render();
    const labels = Array.from(el.querySelectorAll('button[aria-label]')).map((b) =>
      b.getAttribute('aria-label'),
    );
    expect(labels).toContain('Remover Floresta (2 de 3)');
    expect(labels).toContain('Descer Vila (1 de 3)');
  });

  it('mover leva o bloco aberto junto com o item', async () => {
    const { el, settle, host, button } = await render();
    (el.querySelectorAll('summary')[0] as HTMLElement).click(); // abre a Vila
    await new Promise((resolve) => setTimeout(resolve)); // o evento `toggle` do details chega depois do clique
    await settle();
    button('Descer Vila').click();
    host.items.set(['Floresta', 'Vila', 'Ruínas']);
    await settle();
    const open = Array.from(el.querySelectorAll('details')).map((d) => d.open);
    expect(open).toEqual([false, true, false]);
  });

  it('remover um item sobe os blocos abertos depois dele', async () => {
    const { el, settle, host, button } = await render();
    (el.querySelectorAll('summary')[2] as HTMLElement).click(); // abre as Ruínas
    await new Promise((resolve) => setTimeout(resolve));
    await settle();
    button('Remover Vila').click();
    host.items.set(['Floresta', 'Ruínas']);
    await settle();
    const open = Array.from(el.querySelectorAll('details')).map((d) => d.open);
    expect(open).toEqual([false, true]);
  });

  it('no teto de itens o botão de acrescentar bloqueia e diz o motivo', async () => {
    const { el, host, settle } = await render();
    const add = () => addButton(el);
    expect(add().disabled).toBe(false);
    host.max.set(3);
    await settle();
    expect(add().disabled).toBe(true);
    expect(add().getAttribute('aria-describedby')).toBe('list-max');
    expect(el.querySelector('#list-max')?.textContent).toContain('Limite de 3 atingido');
    host.max.set(4);
    await settle();
    expect(add().disabled).toBe(false);
    expect(el.querySelector('#list-max')).toBeNull();
  });
});
