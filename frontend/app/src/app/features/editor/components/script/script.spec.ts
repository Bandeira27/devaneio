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

const base: Campaign = addResource(addNpc(emptyCampaign('c', 'C'), 'Bram'), 'Estresse');
const campaign = signal(base);
const errors = signal<{ path: string; message: string; detail: string }[]>([]);
const locked = signal(false);
const store = {
  campaign,
  rules: signal(rulesView()),
  vocabulary: computed(() => vocabulary(campaign(), rulesView())),
  conditionChoices: computed(() => ({
    campaign: campaign(),
    skills: ['lutar'],
    publicResources: ['ESTRESSE'],
    attributes: ['FOR'],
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
    [owner]="owner()"
    [doc]="doc()"
    (docChange)="doc.set($event)"
  />`,
})
class Host {
  readonly doc = signal<ScriptDoc>([]);
  readonly owner = signal('');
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
  otherwise: [],
  cycle_ack: null,
};

describe('Script', () => {
  beforeEach(() => {
    errors.set([]);
    campaign.set(base);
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
    expect(root.querySelector('[aria-label="Linha nova"]')).toBeNull();
  });

  it('as setas andam pelas sugestões e a escolhida é dita ao leitor de tela', async () => {
    const { root, handle, press } = await render(rule);
    handle(3).focus();
    await press('Enter');
    await press('ArrowDown');
    const field = root.querySelector('[aria-label="Linha nova"]') as HTMLElement;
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

  it('o × ao lado da frase apaga a linha, e a que não pode sair não o tem', async () => {
    const { now, click, button } = await render(rule);
    await click('Apagar a linha 5');
    expect(now().do).toEqual([hurt('2')]);
    expect(button('Apagar a linha 5')).toBeUndefined(); // é o último efeito
    await click('Apagar a linha 3');
    expect(now().when).toEqual([]);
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

  it('a história é do dono do roteiro: outro item com as mesmas linhas não a herda', async () => {
    const { fixture, handle, press, button } = await render([turn(2)]);
    fixture.componentInstance.owner.set('a');
    await fixture.whenStable();
    handle(2).focus();
    await press('Backspace');
    expect(button('Desfazer')).toBeDefined();
    fixture.componentInstance.owner.set('b'); // a lista reaproveita o componente, e o de B também está vazio
    await fixture.whenStable();
    expect(button('Desfazer')).toBeUndefined();
  });

  it('renomear um item recomeça a história: desfazer traria de volta um id que não existe mais', async () => {
    const { fixture, handle, press, button } = await render(rule);
    handle(3).focus();
    await press('Backspace');
    expect((button('Desfazer') as HTMLButtonElement).disabled).toBe(false);
    campaign.set({ ...base, npcs: base.npcs.map((n) => ({ ...n, id: 'zeca', name: 'Zeca' })) });
    await fixture.whenStable();
    expect((button('Desfazer') as HTMLButtonElement).disabled).toBe(true);
  });

  it('dois Ctrl+Z seguidos desfazem duas linhas: o foco não se perde; com Shift não desfaz', async () => {
    const { now, handle, press, type, root } = await render(rule);
    for (const text of ['dano 7', 'dano 8']) {
      handle(6).focus();
      await press('Enter');
      await type(text);
      await press('Enter');
    }
    expect(now().do).toHaveLength(4);
    await press('Z', { ctrlKey: true, shiftKey: true });
    expect(now().do).toHaveLength(4);
    handle(7).focus();
    await press('z', { ctrlKey: true });
    expect(root.contains(document.activeElement)).toBe(true);
    await press('z', { ctrlKey: true });
    expect(now()).toEqual(rule);
    expect(root.contains(document.activeElement)).toBe(true);
  });

  it('um clique noutro convite com a linha em branco aberta não se perde', async () => {
    const { root, fixture, click, button } = await render(rule);
    await click('+ condição');
    const field = document.activeElement as HTMLElement;
    const other = button('+ efeito') as HTMLElement;
    other.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    field.blur();
    await fixture.whenStable();
    expect(root.querySelector('[aria-label="Linha nova"]')).not.toBeNull(); // ainda no lugar, sob o ponteiro
    other.dispatchEvent(new Event('pointerup', { bubbles: true }));
    other.click();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    expect(root.querySelectorAll('[aria-label="Linha nova"]')).toHaveLength(1);
    expect(root.querySelector('[role="listbox"]')?.textContent).toContain('Dar dano');
  });

  it('o número diz ao leitor de tela o que há na linha', async () => {
    const { root, handle } = await render(rule);
    const text = root.querySelector(`#${handle(5).getAttribute('aria-describedby')}`);
    expect(text?.textContent).toContain('sofre');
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

  it('o erro de um passo de dentro do teste aparece nele, e não no teste', async () => {
    const { root } = await render({
      id: 'a',
      name: 'A',
      description: '',
      role: 'action',
      llm: false,
      param: null,
      steps: [
        {
          effect: 'check',
          skill: 'lutar',
          difficulty: 'normal',
          on_pass: [hurt('1'), hurt('XYZ')],
          on_fail: [],
        },
      ],
    } as Action);
    errors.set([
      {
        path: 'rules.0.steps.0', // o caminho é o do `path` do hospedeiro; o servidor aponta o passo de fora
        message: "ação 'a' (campanha), passo 3: fórmula usa 'XYZ'",
        detail: "fórmula usa 'XYZ'",
      },
    ]);
    await vi.waitFor(() =>
      expect(root.querySelector('[data-key="steps.0.on_pass.1"]')?.textContent).toContain(
        "fórmula usa 'XYZ'",
      ),
    );
    expect(root.querySelector('[data-key="steps.0"]')?.textContent).not.toContain('XYZ');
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

  describe('teste e "senão" numa regra', () => {
    const testing: Rule = {
      ...rule,
      do: [
        {
          effect: 'check',
          target: 'each_character',
          skill: 'lutar',
          difficulty: 'normal',
          on_pass: [],
          on_fail: [{ ...hurt('1'), target: 'actor' } as Rule['do'][number] & { effect: 'damage' }],
        },
      ],
    };

    it('lê-se quem testa, os ramos e quem sofre em cada um', async () => {
      const { root, read } = await render(testing);
      const lines = Array.from(root.querySelectorAll('dv-script-line')).map(read);
      expect(lines[4]).toMatch(/^cada personagem testa Lutar/);
      expect(lines[5]).toBe('se passar: (nada acontece)');
      expect(lines[6]).toBe('se falhar:');
      expect(lines[7]).toMatch(/^quem testou sofre/);
    });

    it('escreve um teste, enche um ramo e põe o "senão", só pelo teclado e pelos convites', async () => {
      const { now, handle, press, type, click, button } = await render(rule);
      handle(5).focus();
      await press('Enter');
      await type('testa lutar');
      await press('Enter');
      expect(now().do[1]).toMatchObject({ effect: 'check', target: 'each_character' });
      await click('+ efeito, se falhar');
      await type('dano 1d4');
      await press('Enter');
      expect(now().do[1]).toMatchObject({ on_fail: [{ target: 'actor', amount: '1d4' }] });
      await click('+ senão');
      await type('dano 2');
      await press('Enter');
      expect(now().otherwise).toMatchObject([{ effect: 'damage', amount: '2' }]);
      expect(button('+ senão')).toBeUndefined();
    });

    it('o erro de um efeito de dentro aparece na linha dele, e só nela', async () => {
      errors.set([
        {
          path: 'rules.0.do.0.on_fail.0',
          message: 'fórmula inválida',
          detail: 'fórmula inválida',
        },
      ]);
      const { root, read } = await render(testing);
      const said = Array.from(root.querySelectorAll('dv-script-line'))
        .map(read)
        .filter((text) => text.includes('fórmula inválida'));
      expect(said).toHaveLength(1);
      expect(said[0]).toMatch(/^quem testou/);
    });

    it('o erro de um campo do efeito também cai na linha; o de um ramo não sobe para a do teste', async () => {
      const error = (path: string) => ({ path, message: path, detail: path });
      errors.set([error('rules.0.do.0.on_fail.0.amount'), error('rules.0.do.0.difficulty')]);
      const { root, read } = await render(testing);
      const said = Array.from(root.querySelectorAll('dv-script-line')).map(read);
      expect(said[4]).toContain('rules.0.do.0.difficulty');
      expect(said[4]).not.toContain('on_fail');
      expect(said[7]).toContain('rules.0.do.0.on_fail.0.amount');
    });

    it('os convites do "então" e do "senão" têm nomes diferentes', async () => {
      const { button } = await render({ ...testing, otherwise: [hurt('2')] });
      expect(button('+ efeito')).toBeDefined();
      expect(button('+ efeito, no senão')).toBeDefined();
    });

    it('sem quem o evento afete, "essa pessoa" que testa fica marcada com o motivo', async () => {
      const step = { ...testing.do[0], target: 'actor' } as Rule['do'][number];
      const { root, read } = await render({ ...testing, do: [step] });
      expect(read(root.querySelectorAll('dv-script-line')[4])).toContain(
        'este gatilho não afeta ninguém',
      );
    });
  });
});
