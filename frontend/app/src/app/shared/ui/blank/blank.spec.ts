import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DvBlank, type BlankOption } from './blank';
import { DvBlankField } from './blank-field';
import { allByRole, openSheet } from '../../../testing/query';

/** As escolhas da folha aberta (cada uma se diz pressionada ou não). */
const choicesOpen = (): HTMLButtonElement[] =>
  allByRole(openSheet() as HTMLElement, 'button').filter((b) =>
    b.hasAttribute('aria-pressed'),
  ) as HTMLButtonElement[];

@Component({
  imports: [DvBlank],
  template: `<dv-blank label="Quem" [options]="options" [invalid]="invalid()" [(value)]="value" />`,
})
class Host {
  readonly value = signal('each');
  readonly invalid = signal('');
  options: BlankOption[] = [
    {
      value: 'actor',
      label: 'essa pessoa',
      disabled: true,
      hint: 'Este gatilho não afeta ninguém',
    },
    { value: 'each', label: 'cada personagem' },
    { value: 'bram', label: 'Bram' },
  ];
}

/** Liga ou desliga a tela larga (o jsdom não tem `matchMedia`); `vi.unstubAllGlobals` desfaz. */
function screen(wide: boolean): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: wide,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

async function render(wide = false) {
  screen(wide);
  const fixture = TestBed.createComponent(Host);
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  const blank = () => allByRole(el, 'button')[0] as HTMLButtonElement;
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  };
  return { fixture, el, blank, settle, host: fixture.componentInstance };
}

describe('DvBlank', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.querySelectorAll('.cdk-overlay-container').forEach((c) => c.replaceChildren());
  });

  it('mostra a escolha na frase, com o nome acessível de quem escolhe', async () => {
    const { blank } = await render();
    expect(blank().textContent?.trim()).toBe('cada personagem');
    expect(blank().getAttribute('aria-label')).toBe('Quem: cada personagem');
    expect(blank().classList).not.toContain('blank--empty');
  });

  it('sem escolha mostra o texto de espera; um item que foi removido aparece como "não existe mais"', async () => {
    const { blank, host, fixture } = await render();
    host.value.set('');
    await fixture.whenStable();
    expect(blank().textContent?.trim()).toBe('escolha');
    expect(blank().classList).toContain('blank--empty');
    host.value.set('vael');
    await fixture.whenStable();
    expect(blank().textContent?.trim()).toBe('não existe mais');
    expect(blank().classList).toContain('blank--invalid');
    expect(blank().getAttribute('aria-invalid')).toBe('true');
  });

  it('a escolha que não vale mais fica marcada, com ícone e o motivo escrito ao lado', async () => {
    const { blank, host, fixture, el } = await render();
    host.invalid.set('este gatilho não afeta ninguém');
    await fixture.whenStable();
    expect(blank().classList).toContain('blank--invalid');
    expect(blank().getAttribute('aria-invalid')).toBe('true');
    expect(blank().getAttribute('aria-label')).toBe('Quem: cada personagem');
    const why = el.querySelector(`#${blank().getAttribute('aria-describedby')}`);
    expect(why?.textContent?.trim()).toBe('este gatilho não afeta ninguém');
    expect(why?.classList).not.toContain('dv-visually-hidden'); // a cor sozinha não basta
    expect(blank().querySelector('dv-icon')).not.toBeNull();
  });

  it('em tela estreita abre uma folha; tocar numa escolha muda o valor, e a desabilitada não se toca', async () => {
    const { blank, settle, host } = await render(false);
    expect(blank().getAttribute('aria-haspopup')).toBe('dialog');
    blank().click();
    await settle();
    const choices = choicesOpen();
    expect(choices.map((c) => c.querySelector('span')?.textContent?.trim())).toEqual([
      'essa pessoa',
      'cada personagem',
      'Bram',
    ]);
    // Desabilitada, mas alcançável pelo teclado (o motivo se lê), como no menu da tela larga.
    expect(choices[0]?.getAttribute('aria-disabled')).toBe('true');
    expect(choices[0]?.disabled).toBe(false);
    expect(choices[0]?.textContent).toContain('Este gatilho não afeta ninguém');
    expect(choices[1]?.getAttribute('aria-pressed')).toBe('true');
    choices[0]?.click();
    await settle();
    expect(host.value()).toBe('each');
    expect(choicesOpen().length).toBeGreaterThan(0); // a folha continua aberta
    choices[2]?.click();
    await settle();
    expect(host.value()).toBe('bram');
  });

  it('em tela larga abre um menu de escolha única; escolher muda o valor', async () => {
    const { blank, settle, host } = await render(true);
    expect(blank().getAttribute('aria-haspopup')).toBe('menu');
    blank().click();
    await settle();
    const items = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'),
    );
    expect(items.map((i) => i.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false']);
    expect(items[0]?.getAttribute('aria-disabled')).toBe('true');
    items[2]?.click();
    await settle();
    expect(host.value()).toBe('bram');
  });
});

@Component({
  imports: [DvBlank],
  template: `<dv-blank
    label="Acrescentar condição"
    placeholder="condição"
    [action]="true"
    [options]="options"
    (picked)="picked.set($event)"
  />`,
})
class ActionHost {
  readonly picked = signal('');
  options: BlankOption[] = [
    { value: 'at_location', label: 'O grupo estiver num lugar' },
    { value: 'npc_down', label: 'Um NPC estiver caído', disabled: true, hint: 'Ainda não há NPCs' },
  ];
}

describe('DvBlank como ação', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('é uma ação: nome só do rótulo, escolha sai por picked e a lacuna continua igual', async () => {
    screen(false);
    const fixture = TestBed.createComponent(ActionHost);
    await fixture.whenStable();
    const blank = (fixture.nativeElement as HTMLElement).querySelector(
      'button.blank',
    ) as HTMLButtonElement;
    expect(blank.getAttribute('aria-label')).toBe('Acrescentar condição');
    expect(blank.classList).toContain('blank--action');
    blank.click();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    choicesOpen()[0]?.click();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    expect(fixture.componentInstance.picked()).toBe('at_location');
    expect(blank.textContent?.trim()).toBe('condição');
  });
});

@Component({
  imports: [DvBlankField],
  template: `<dv-blank-field label="Quanto" [invalid]="invalid()" [(value)]="value" />`,
})
class FieldHost {
  readonly value = signal('1');
  readonly invalid = signal('');
}

describe('DvBlankField', () => {
  it('escrever muda o valor a cada tecla', async () => {
    const fixture = TestBed.createComponent(FieldHost);
    await fixture.whenStable();
    const input = (fixture.nativeElement as HTMLElement).querySelector('input') as HTMLInputElement;
    expect(input.value).toBe('1');
    expect(input.getAttribute('aria-label')).toBe('Quanto');
    input.value = '1d4';
    input.dispatchEvent(new Event('input'));
    expect(fixture.componentInstance.value()).toBe('1d4');
  });

  it('o texto que não vale fica marcado, com o motivo ligado ao campo', async () => {
    const fixture = TestBed.createComponent(FieldHost);
    fixture.componentInstance.invalid.set('“XYZ” não é atributo nem recurso');
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const input = el.querySelector('input') as HTMLInputElement;
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const why = el.querySelector(`#${input.getAttribute('aria-describedby')}`);
    expect(why?.textContent).toBe('“XYZ” não é atributo nem recurso');
  });
});
