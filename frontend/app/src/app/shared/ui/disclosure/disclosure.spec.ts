import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DvDisclosure } from './disclosure';

@Component({
  imports: [DvDisclosure],
  template: `<dv-disclosure label="detalhes" [(open)]="open"
    ><p>Como foi resolvido.</p></dv-disclosure
  >`,
})
class Host {
  readonly open = signal(false);
}

@Component({
  imports: [DvDisclosure],
  template: `<dv-disclosure label="notas" [autoOpen]="text() !== ''">x</dv-disclosure>`,
})
class AutoHost {
  readonly text = signal('');
}

@Component({
  imports: [DvDisclosure],
  template: `<dv-disclosure label="Mais opções" detail="identificador" [(open)]="open"
    >x</dv-disclosure
  >`,
})
class DetailHost {
  readonly open = signal(false);
}

describe('DvDisclosure', () => {
  async function render() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const details = (fixture.nativeElement as HTMLElement).querySelector(
      'details',
    ) as HTMLDetailsElement;
    return { fixture, details, host: fixture.componentInstance };
  }

  it('nasce fechado, com o resumo e o conteúdo projetado', async () => {
    const { details } = await render();
    expect(details.open).toBe(false);
    expect(details.querySelector('summary')?.textContent).toBe('detalhes');
    expect(details.textContent).toContain('Como foi resolvido.');
  });

  it('fechado, diz o que há dentro; aberto, só o título', async () => {
    const fixture = TestBed.createComponent(DetailHost);
    await fixture.whenStable();
    const summary = () => (fixture.nativeElement as HTMLElement).querySelector('summary');
    expect(summary()?.textContent).toContain('identificador');
    fixture.componentInstance.open.set(true);
    await fixture.whenStable();
    expect(summary()?.textContent).toBe('Mais opções');
  });

  it('`autoOpen` abre quando fica verdadeiro e não fecha quando deixa de ser', async () => {
    const fixture = TestBed.createComponent(AutoHost);
    await fixture.whenStable();
    const details = (fixture.nativeElement as HTMLElement).querySelector(
      'details',
    ) as HTMLDetailsElement;
    expect(details.open).toBe(false);
    fixture.componentInstance.text.set('algo');
    await fixture.whenStable();
    expect(details.open).toBe(true);
    fixture.componentInstance.text.set('');
    await fixture.whenStable();
    expect(details.open).toBe(true);
  });

  it('abre quando o pai manda e avisa o pai quando o usuário abre', async () => {
    const { fixture, details, host } = await render();
    host.open.set(true);
    await fixture.whenStable();
    expect(details.open).toBe(true);
    host.open.set(false);
    await fixture.whenStable();
    details.open = true;
    details.dispatchEvent(new Event('toggle'));
    expect(host.open()).toBe(true);
  });
});
