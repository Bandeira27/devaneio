import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DvHelp } from './help';

@Component({
  imports: [DvHelp],
  template: `<dv-help about="o roteiro"><p>Clique para trocar.</p></dv-help>`,
})
class Host {}

describe('DvHelp', () => {
  async function render() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    document.body.append(root);
    const button = root.querySelector('button') as HTMLButtonElement;
    const panel = () => document.querySelector<HTMLElement>('[role="dialog"]');
    const click = async () => {
      button.click();
      await fixture.whenStable();
    };
    return { fixture, button, panel, click };
  }

  it('fechada, só o "?" com nome; aberta, a explicação recebe o foco', async () => {
    const { button, panel, click } = await render();
    expect(button.getAttribute('aria-label')).toBe('Ajuda sobre o roteiro');
    expect(panel()).toBeNull();
    await click();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(panel()?.textContent).toContain('Clique para trocar.');
    expect(document.activeElement).toBe(panel());
    await click();
    expect(panel()).toBeNull();
  });

  it('Esc fecha e devolve o foco ao botão', async () => {
    const { fixture, button, panel, click } = await render();
    await click();
    panel()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(button);
  });
});
