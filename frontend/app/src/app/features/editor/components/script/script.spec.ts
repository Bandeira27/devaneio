import { Component, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { Action, Campaign, Rule } from '@contract/api_responses';
import { addNpc, addResource, emptyCampaign } from '@shared/game/campaign-edit';
import type { RuleCondition } from '@shared/game/references';
import type { ScriptDoc } from '@shared/game/script';
import { rulesView } from '../../../../testing/fixtures';
import { EditorStore } from '../../editor.store';
import { vocabulary } from '../rule-vocabulary';
import { Script } from './script';

const campaign: Campaign = addResource(addNpc(emptyCampaign('c', 'C'), 'Bram'), 'Estresse');
const errors = signal<{ path: string; message: string; detail: string }[]>([]);
const locked = signal(false);
const store = {
  campaign: signal(campaign),
  rules: signal(rulesView()),
  vocabulary: computed(() => vocabulary(campaign, rulesView())),
  conditionChoices: computed(() => ({
    campaign,
    skills: ['lutar'],
    publicResources: ['ESTRESSE'],
    items: ['punhos'],
  })),
  eventsWithActor: () => rulesView().events_with_actor,
  errors,
  errorAt: (path: string) => errors().find((e) => e.path === path)?.message ?? '',
  locked,
};

@Component({
  imports: [Script],
  template: `<dv-script
    label="Roteiro"
    path="rules.0"
    [doc]="doc()"
    (docChange)="doc.set($event)"
  />`,
})
class Host {
  readonly doc = signal<ScriptDoc>([]);
}

const turn = (n: number): RuleCondition => ({ kind: 'turn_at_least', turn: n });
const hurt = (amount: string): Rule['do'][number] => ({
  effect: 'damage',
  target: 'each_character',
  npc_id: null,
  amount,
  source: 'regra',
});
const rule: Rule = {
  id: 'r',
  name: 'R',
  description: '',
  on: { event: 'turn_end' },
  when: [turn(2)],
  do: [hurt('1'), hurt('2')],
  cycle_ack: null,
};

describe('Script', () => {
  beforeEach(() => {
    errors.set([]);
    locked.set(false);
    Element.prototype.scrollIntoView = () => undefined; // o jsdom não o tem
    TestBed.configureTestingModule({ providers: [{ provide: EditorStore, useValue: store }] });
  });

  async function render(doc: ScriptDoc) {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.doc.set(doc);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const now = () => fixture.componentInstance.doc() as Rule;
    const read = (el: Element | null | undefined) =>
      (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
    const handle = (n: number) =>
      root.querySelector(`[aria-label^="Linha ${n}"][data-handle]`) as HTMLElement;
    const press = async (key: string, more: KeyboardEventInit = {}) => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more }),
      );
      await fixture.whenStable();
    };
    const type = async (text: string) => {
      const field = document.activeElement as HTMLInputElement;
      field.value = text;
      field.dispatchEvent(new Event('input', { bubbles: true }));
      await fixture.whenStable();
    };
    const button = (name: string) =>
      Array.from(root.querySelectorAll('button')).find(
        (b) => b.getAttribute('aria-label') === name || read(b) === name,
      );
    const click = async (name: string) => {
      button(name)?.click();
      await fixture.whenStable();
    };
    document.body.append(root);
    const focused = () => document.activeElement?.getAttribute('aria-label') ?? '';
    return { fixture, root, now, read, handle, press, type, button, click, focused };
  }

  it('lê como código: linhas numeradas, o recuo dito a quem não o vê', async () => {
    const { root, read, handle } = await render({
      ...rule,
      when: [{ kind: 'any', of: [turn(2), turn(3)] }],
    });
    const lines = Array.from(root.querySelectorAll('dv-script-line')).map(read);
    expect(lines[0]).toMatch(/^quando o turno acabar/i);
    expect(lines[1]).toBe('se');
    expect(lines[2]).toBe('ao menos uma destas valer:');
    expect(lines[5]).toBe('então');
    expect(handle(4).getAttribute('aria-label')).toBe('Linha 4, dentro da 3');
    expect(root.querySelector('[role="list"]')?.getAttribute('aria-label')).toBe('Roteiro');
  });

  it('só pelo teclado: Enter abre a linha, o que se digita já entra, Enter a põe e o foco vai a ela', async () => {
    const { now, handle, press, type, focused } = await render(rule);
    handle(5).focus();
    await press('Enter');
    expect(focused()).toBe('Linha nova');
    await type('bram dano 1d4');
    await press('Enter');
    expect(now().do.map((e) => ('amount' in e ? e.amount : ''))).toEqual(['1', '1d4', '2']);
    expect(focused()).toContain('Quem');
  });

  it('o foco chega ao campo novo na mesma hora, sem esperar o quadro', async () => {
    const { handle, focused } = await render(rule);
    handle(5).focus();
    handle(5).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(focused()).toBe('Linha nova');
  });

  it('Esc desiste e devolve o foco à linha; sugestão com motivo não entra', async () => {
    const { now, handle, press, type, focused, root } = await render(rule);
    handle(3).focus();
    await press('Enter');
    await type('dar dano');
    await press('Enter');
    expect(now()).toEqual(rule);
    expect(root.querySelector('[role="option"]')?.getAttribute('aria-disabled')).toBe('true');
    await press('Escape');
    expect(focused()).toBe('Linha 3, dentro da 2');
    expect(root.querySelector('[role="combobox"]')).toBeNull();
  });

  it('as setas andam pelas sugestões e a escolhida é dita ao leitor de tela', async () => {
    const { root, handle, press } = await render(rule);
    handle(3).focus();
    await press('Enter');
    await press('ArrowDown');
    const field = root.querySelector('[role="combobox"]') as HTMLElement;
    const active = document.getElementById(field.getAttribute('aria-activedescendant') ?? '');
    expect(active?.getAttribute('aria-selected')).toBe('true');
    expect(active).toBe(root.querySelectorAll('[role="option"]')[1]);
  });

  it('no número: setas andam, Alt com seta move e leva o foco, Backspace apaga', async () => {
    const { now, handle, press, focused } = await render(rule);
    handle(5).focus();
    await press('ArrowDown');
    expect(focused()).toBe('Linha 6, dentro da 4');
    await press('ArrowUp', { altKey: true });
    expect(now().do).toEqual([hurt('2'), hurt('1')]);
    expect(focused()).toBe('Linha 5, dentro da 4');
    await press('Backspace');
    expect(now().do).toEqual([hurt('1')]);
    expect(focused()).toBe('Linha 5, dentro da 4');
  });

  it('a linha que não pode sair diz por quê, por tecla e por toque', async () => {
    const { root, now, handle, press, button } = await render({ ...rule, do: [hurt('1')] });
    handle(5).focus();
    await press('Backspace');
    expect(now().do).toHaveLength(1);
    expect(root.textContent).toContain('Toda regra precisa de um efeito.');
    expect(button('Apagar')).toBeUndefined();
  });

  it('por toque: o número mostra os comandos, e o convite no fim de cada parte acrescenta', async () => {
    const { root, now, handle, click, fixture } = await render(rule);
    handle(3).click();
    await fixture.whenStable();
    await click('Apagar');
    expect(now().when).toEqual([]);

    await click('+ condição');
    const option = Array.from(root.querySelectorAll<HTMLElement>('[role="option"]')).find((o) =>
      o.textContent?.includes('O turno for tal'),
    );
    option?.click();
    await fixture.whenStable();
    expect(now().when).toEqual([turn(1)]);
  });

  it('Ctrl+Z desfaz mudança por mudança; digitar num campo conta como uma só', async () => {
    const { root, now, press, type, handle, button } = await render(rule);
    const amount = root.querySelector('[data-key="do.0"] input') as HTMLInputElement;
    amount.focus();
    await type('1');
    await type('1d');
    await type('1d6');
    handle(6).focus();
    await press('Backspace');
    expect(now().do).toEqual([hurt('1d6')]);
    await press('z', { ctrlKey: true });
    expect(now().do).toEqual([hurt('1d6'), hurt('2')]);
    await press('z', { ctrlKey: true });
    expect(now()).toEqual(rule);
    expect((button('Desfazer') as HTMLButtonElement).disabled).toBe(true);
  });

  it('desfazer não mexe no nome mudado depois, e a história não passa para outro roteiro', async () => {
    const { fixture, now, handle, press, button } = await render(rule);
    handle(6).focus();
    await press('Backspace');
    fixture.componentInstance.doc.set({ ...now(), name: 'Outro nome' });
    await fixture.whenStable();
    await press('z', { ctrlKey: true });
    expect(now()).toEqual({ ...rule, name: 'Outro nome' });

    handle(6).focus();
    await press('Backspace');
    fixture.componentInstance.doc.set({ ...rule, id: 'outra', when: [turn(9)] });
    await fixture.whenStable();
    expect((button('Desfazer') as HTMLButtonElement).disabled).toBe(true);
  });

  it('Enter num campo de número abre a linha de baixo', async () => {
    const { root, press, focused } = await render(rule);
    (root.querySelector('[data-key="do.0"] input') as HTMLInputElement).focus();
    await press('Enter');
    expect(focused()).toBe('Linha nova');
  });

  it('o erro do servidor aparece na linha dele', async () => {
    const { root } = await render(rule);
    errors.set([
      { path: 'rules.0.when.0', message: 'turno inválido', detail: '' },
      { path: 'rules.0.do.1', message: 'x', detail: "fórmula usa 'XYZ'" },
    ]);
    await vi.waitFor(() =>
      expect(root.querySelector('[data-key="when.0"]')?.textContent).toContain('turno inválido'),
    );
    expect(root.querySelector('[data-key="do.1"]')?.textContent).toContain("fórmula usa 'XYZ'");
    expect(root.querySelector('[data-key="do.0"]')?.textContent).not.toContain('XYZ');
  });

  it('uma ação mostra o teste com os dois ramos, e escreve dentro deles', async () => {
    const action: Action = {
      id: 'a',
      name: 'Benzer',
      description: '',
      role: 'action',
      llm: false,
      param: null,
      steps: [{ effect: 'check', skill: 'lutar', difficulty: 'normal', on_pass: [], on_fail: [] }],
    };
    const { root, now, read, click, type, press } = await render(action);
    expect(read(root.querySelector('dv-script-line'))).toBe('quando alguém usar Benzer:');
    expect(root.textContent).toContain('(nada acontece)');
    await click('+ passo, se falhar');
    await type('quem usa dano 2');
    await press('Enter');
    expect((now() as unknown as Action).steps[0]).toMatchObject({
      on_pass: [],
      on_fail: [{ effect: 'damage', target: 'actor', amount: '2' }],
    });
  });

  it('só para ler: sem convites, sem comandos e sem desfazer', async () => {
    locked.set(true);
    const { root, now, handle, press, button, fixture } = await render(rule);
    handle(5).click();
    await fixture.whenStable();
    expect(button('Linha abaixo')).toBeUndefined();
    expect(button('+ efeito')).toBeUndefined();
    expect(root.querySelector('kbd')).toBeNull();
    await press('Backspace');
    expect(now()).toEqual(rule);
  });
});
