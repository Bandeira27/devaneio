import type { Action, Campaign, ValidationReport } from '@contract/api_responses';
import { hostCampaign } from '../../testing/fixtures';
import { issue, open } from './editor.testing';
import { allByRole, byRole } from '../../testing/query';

const feitico: Action = {
  id: 'feitico',
  name: 'Lançar feitiço',
  description: '',
  role: 'action',
  llm: true,
  param: 'npc',
  steps: [
    {
      effect: 'check',
      skill: 'investigar',
      difficulty: 'normal',
      on_pass: [{ effect: 'damage', target: 'param', npc_id: null, amount: '2', source: 'regra' }],
      on_fail: [],
    },
  ],
};

const PHRASE =
  'Lançar feitiço (alvo: um NPC daqui): testa Investigar (Normal); se passar, o alvo escolhido sofre 2 de dano.';
const campaign: Campaign = { ...hostCampaign, id: 'c', actions: [feitico] };

function report(over: Partial<ValidationReport> = {}): ValidationReport {
  return {
    ok: true,
    errors: [],
    findings: [],
    rules: [],
    cycles: [],
    actions: [{ id: 'feitico', name: 'Lançar feitiço', origin: 'campaign', phrase: PHRASE }],
    ...over,
  };
}

/** Abre o roteiro na seção de ações, e com `action` já na tela da primeira ação. */
async function openActions(options: { report?: ValidationReport; action?: boolean } = {}) {
  const app = await open('/c/c/roteiro/acoes', { campaign, report: options.report ?? report() });
  await app.click('a[href="/c/c/roteiro/acoes"]');
  if (options.action) {
    await app.click('a[href="/c/c/roteiro/acoes/0"]');
  }
  const section = () => app.root().querySelector('dv-item-page, dv-actions-section') as HTMLElement;
  const last = () => app.validations.at(-1) as Campaign;
  /** Escreve uma linha no fim de uma parte ("passo", "passo, se passar"). */
  const add = async (part: string, label: string) => {
    byRole(section(), 'button', `+ ${part}`)?.click();
    await app.settle();
    allByRole(section(), 'option')
      .find((o) => o.textContent?.trim() === label)
      ?.click();
    await app.settle();
    await app.answer();
  };
  return { ...app, section, last, add };
}

describe('Editor de campanhas: ações', () => {
  it('a lista mostra a ação com quem a usa e a frase do servidor', async () => {
    const { section } = await openActions();
    expect(section().textContent).toContain('Lançar feitiço');
    expect(section().textContent).toContain('o mestre de IA pode propor');
    expect(section().textContent).toContain(PHRASE);
    expect(section().textContent).toContain('não tem ações');
  });

  it('um erro no caminho da ação a marca na lista', async () => {
    const { section } = await openActions({
      report: report({ ok: false, errors: [issue('actions.0.steps.0', 'passo 1: falta algo')] }),
    });
    expect(section().textContent).toContain('Precisa de atenção');
  });

  it('a tela da ação mostra os passos, os ramos e a frase', async () => {
    const { section } = await openActions({ action: true });
    expect(byRole(section(), 'heading', 'Lançar feitiço')).not.toBeNull();
    const read = (section().textContent ?? '').replace(/\s+/g, ' ');
    expect(read).toContain('quando alguém usar Lançar feitiço:');
    expect(read).toContain('se passar:');
    expect(read).toContain('se falhar: (nada acontece)');
    expect(section().textContent).toContain('Usados: 2');
    expect(section().textContent).toContain(PHRASE);
  });

  it('o erro de um passo aparece na lacuna dele e o da ação, no aviso', async () => {
    const { section } = await openActions({
      action: true,
      report: report({
        ok: false,
        errors: [
          issue('actions.0', 'uma ação do anfitrião não pode ser proposta pelo mestre de IA'),
          issue('actions.0.steps.0', 'passo 1: habilidade não existe', {
            detail: 'passo 1: habilidade não existe',
          }),
        ],
      }),
    });
    expect(section().textContent).toContain('Antes de gravar, resolva');
    expect(section().textContent).toContain('não pode ser proposta pelo mestre de IA');
    const step = byRole(section(), 'button', 'Linha 2, dentro da 1')?.closest('li');
    expect(step?.textContent).toContain('habilidade não existe');
    expect(step?.querySelector('[aria-invalid="true"]')).not.toBeNull();
  });

  it('"Nova ação" acrescenta uma ação e abre a tela dela', async () => {
    const { section, last, settle, answer } = await openActions();
    const create = Array.from(section().querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Nova ação'),
    );
    expect(create).toBeDefined();
    create?.click();
    await new Promise((resolve) => setTimeout(resolve));
    await settle();
    await answer();
    expect(last().actions.map((a) => a.name)).toContain('Nova ação');
  });

  it('trocar quem pode usar para o anfitrião desmarca o mestre de IA', async () => {
    const { section, last, answer, settle } = await openActions({ action: true });
    const who = allByRole(section(), 'combobox').find((c) =>
      c.textContent?.includes('Só o anfitrião'),
    ) as HTMLSelectElement;
    who.value = 'host';
    who.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    await answer();
    expect(last().actions[0]?.role).toBe('host');
    expect(last().actions[0]?.llm).toBe(false);
  });

  it('acrescentar um passo põe o passo na ação, no fim ou dentro do teste', async () => {
    const { last, add } = await openActions({ action: true });
    await add('passo', 'Mover o grupo');
    expect(last().actions[0]?.steps.map((s) => s.effect)).toEqual(['check', 'move']);
    await add('passo, se falhar', 'Curar');
    expect(last().actions[0]?.steps[0]).toMatchObject({ on_fail: [{ effect: 'heal' }] });
  });

  it('tirar o último passo de uma ação não é possível, e a tela diz por quê', async () => {
    const { section, last, settle } = await openActions({ action: true });
    byRole(section(), 'button', 'Linha 2, dentro da 1')?.click();
    await settle();
    expect(byRole(section(), 'button', 'Apagar')).toBeNull();
    expect(section().textContent).toContain('Toda ação precisa de um passo.');
    expect(last().actions[0]?.steps).toHaveLength(1);
  });
});
