import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { allByRole, byRole, openSheet, sheetButton } from '../../../../testing/query';
import { SaveActions, type SaveBlocks, type SaveChoice } from './save-actions';

@Component({
  imports: [SaveActions],
  template: `
    <dv-save-actions
      [errors]="errors()"
      [dirty]="dirty()"
      [isNew]="isNew()"
      [busy]="busy()"
      [blocks]="blocks()"
      (picked)="picked.push($event)"
    />
  `,
})
class Host {
  readonly errors = signal(0);
  readonly dirty = signal(true);
  readonly isNew = signal(false);
  readonly busy = signal(false);
  readonly blocks = signal<SaveBlocks>({ draft: '', finish: '' });
  readonly picked: SaveChoice[] = [];
}

describe('SaveActions', () => {
  function render() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const update = (change: (host: Host) => void) => {
      change(fixture.componentInstance);
      fixture.detectChanges();
    };
    const click = async (name: string) => {
      byRole(root, 'button', name)?.click();
      await fixture.whenStable();
    };
    return { host: fixture.componentInstance, root, update, click, fixture };
  }

  it('diz uma situação só: os erros, o rascunho ou finalizada', () => {
    const { root, update } = render();
    const badges = () =>
      Array.from(root.querySelectorAll('dv-badge')).map((badge) => badge.textContent?.trim());
    expect(badges()).toEqual(['Rascunho']);
    update((host) => host.errors.set(2));
    expect(badges()).toEqual(['2 erros']);
    update((host) => {
      host.errors.set(0);
      host.dirty.set(false);
    });
    expect(badges()).toEqual(['Finalizada']);
    update((host) => host.isNew.set(true));
    expect(badges()).toEqual([]); // nunca foi finalizada
  });

  it('uma ação bloqueada não se escolhe e diz por quê', async () => {
    const { host, root, update, click } = render();
    update((h) => h.blocks.set({ draft: '', finish: 'Corrija o erro antes de finalizar.' }));
    await click('Finalizar campanha');
    await click('Salvar rascunho');
    expect(host.picked).toEqual(['draft']);
    const id = byRole(root, 'button', 'Finalizar campanha')?.getAttribute('aria-describedby');
    expect(root.querySelector(`#${id}`)?.textContent).toContain('Corrija o erro');
  });

  it('"Salvar" abre a folha com as duas ações, e a escolhida sai por ela', async () => {
    const { host, click, fixture } = render();
    await click('Salvar');
    const sheet = openSheet() as HTMLElement;
    expect(
      allByRole(sheet, 'button')
        .map((button) => button.textContent?.trim())
        .filter(Boolean),
    ).toEqual(['Salvar rascunho', 'Finalizar campanha']);
    expect(sheet.textContent).toContain('mesmo com erros');
    sheetButton('Finalizar campanha')?.click();
    await fixture.whenStable();
    expect(host.picked).toEqual(['finish']);
  });

  it('na folha, o motivo toma o lugar da explicação e acompanha a mudança', async () => {
    const { host, update, click, fixture } = render();
    update((h) => h.blocks.set({ draft: '', finish: 'Conferindo a campanha…' }));
    await click('Salvar');
    expect(openSheet()?.textContent).toContain('Conferindo a campanha…');
    sheetButton('Finalizar campanha')?.click();
    await fixture.whenStable();
    expect(host.picked).toEqual([]);
    update((h) => h.blocks.set({ draft: '', finish: '' }));
    await fixture.whenStable();
    expect(openSheet()?.textContent).toContain('Fica pronta para jogar');
  });
});
