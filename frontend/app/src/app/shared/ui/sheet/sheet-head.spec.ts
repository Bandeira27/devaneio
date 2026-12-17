import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DvSheetHead } from './sheet-head';
import { SheetRef } from './sheet';

@Component({ imports: [DvSheetHead], template: '<dv-sheet-head title="Ir para" />' })
class Host {}

describe('DvSheetHead', () => {
  it('mostra o título e o botão Fechar fecha a folha sem escolher nada', async () => {
    const close = vi.fn();
    TestBed.configureTestingModule({ providers: [{ provide: SheetRef, useValue: { close } }] });
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('h2')?.textContent).toBe('Ir para');
    const button = root.querySelector('button') as HTMLButtonElement;
    expect(button.getAttribute('aria-label')).toBe('Fechar'); // só ícone: o nome vem do aria-label
    button.click();
    expect(close).toHaveBeenCalledWith();
  });

  it('tem a alça de arrastar, escondida do leitor de tela (fechar já tem botão, Esc e fundo)', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: SheetRef, useValue: { close: vi.fn() } }],
    });
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const handle = (fixture.nativeElement as HTMLElement).querySelector('.dv-sheet__handle');
    expect(handle).not.toBeNull();
    expect(handle?.getAttribute('aria-hidden')).toBe('true');
  });
});
