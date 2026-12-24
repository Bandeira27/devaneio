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
  imports: [DvBlankField],
  template: `<dv-blank-field label="Quanto" [invalid]="invalid()" [(value)]="value" />`,
})
class FieldHost {
  readonly value = signal('1');
  readonly invalid = signal('');
}

@Component({
  imports: [DvBlankField],
  template: `<dv-blank-field label="Quanto" [options]="options" [(value)]="value" />`,
})
class DiceHost {
  readonly value = signal('1');
  readonly options: BlankOption[] = [
    { value: '1d4', label: '1d4', hint: 'sorteia de 1 a 4' },
    { value: '1d6', label: '1d6', hint: 'sorteia de 1 a 6' },
  ];
}

@Component({
  imports: [DvBlankField],
  template: `<dv-blank-field label="Quanto" [names]="names" [(value)]="value" />`,
})
class FormulaHost {
  readonly value = signal('1d4 + FOR');
  readonly names = [{ id: 'FOR', name: 'Força', min: 1, max: 5 }];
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

  it('numa conta, mostra e aceita o nome e guarda a sigla; o que se digita não pula', async () => {
    const fixture = TestBed.createComponent(FormulaHost);
    await fixture.whenStable();
    const input = (fixture.nativeElement as HTMLElement).querySelector('input') as HTMLInputElement;
    const { value } = fixture.componentInstance;
    expect(input.value).toBe('1d4 + Força');
    for (const [text, stored] of [
      ['FO', 'FO'],
      ['FOR', 'FOR'],
      ['forca + 1', 'FOR + 1'],
    ] as const) {
      input.value = text;
      input.dispatchEvent(new Event('input'));
      await fixture.whenStable();
      expect([value(), input.value]).toEqual([stored, text]);
    }
    input.dispatchEvent(new Event('blur'));
    await fixture.whenStable();
    expect(input.value).toBe('Força + 1');
  });

  describe('com valores prontos', () => {
    async function open() {
      const fixture = TestBed.createComponent(DiceHost);
      await fixture.whenStable();
      const input = (fixture.nativeElement as HTMLElement).querySelector(
        'input',
      ) as HTMLInputElement;
      document.body.append(fixture.nativeElement as HTMLElement);
      const options = () => Array.from(document.querySelectorAll<HTMLElement>('[role="option"]'));
      const key = async (name: string) => {
        const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
        input.dispatchEvent(event);
        await fixture.whenStable();
        return event;
      };
      input.focus();
      await fixture.whenStable();
      return { fixture, input, options, key, value: fixture.componentInstance.value };
    }

    it('entrar no campo mostra os dados; tocar num deles o põe e fecha a lista', async () => {
      const { fixture, input, options, value } = await open();
      expect(options().map((o) => o.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
        '1d4 sorteia de 1 a 4',
        '1d6 sorteia de 1 a 6',
      ]);
      expect(input.getAttribute('aria-expanded')).toBe('true');
      options()[1]?.click();
      await fixture.whenStable();
      expect(value()).toBe('1d6');
      expect(options()).toEqual([]);
    });

    it('as setas andam e Enter escolhe; sem andar, Enter é de quem usa o campo', async () => {
      const { input, options, key, value } = await open();
      expect((await key('Enter')).defaultPrevented).toBe(false);
      await key('ArrowDown');
      expect(input.getAttribute('aria-activedescendant')).toBe(options()[0]?.id);
      expect((await key('Enter')).defaultPrevented).toBe(true);
      expect(value()).toBe('1d4');
      await key('ArrowUp'); // reabre pelo fim
      expect(options()[1]?.getAttribute('aria-selected')).toBe('true');
      await key('Escape');
      expect(options()).toEqual([]);
    });

    it('escrever outro valor fecha a lista e vale o que se escreveu', async () => {
      const { fixture, input, options, value } = await open();
      input.value = '3d8';
      input.dispatchEvent(new Event('input'));
      await fixture.whenStable();
      expect(value()).toBe('3d8');
      expect(options()).toEqual([]);
    });
  });
});
