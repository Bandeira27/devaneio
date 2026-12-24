import type { Campaign } from '@contract/api_responses';
import { hostCampaign } from '../../testing/fixtures';
import { open } from './editor.testing';

interface LifeBody {
  campaign?: Campaign;
  attributes: Record<string, number>;
  resources: Record<string, number>;
}

/** Abre o roteiro na seção NPCs; cada NPC pergunta ao servidor a vida que o sistema lhe daria. */
async function openNpcs(campaign: Campaign = { ...hostCampaign, id: 'c' }) {
  const app = await open('/c/c/roteiro', { campaign });
  await app.click('a[href="/c/c/roteiro/npcs"]');
  await app.click('a[href="/c/c/roteiro/npcs/0"]');
  await app.settle();
  const box = (n = 0) => app.root().querySelectorAll('dv-npc-attributes')[n] as HTMLElement;
  const asks = () => app.http.match('/editor/npc-life');
  /** Responde a todos os pedidos de vida que estão esperando; devolve o que cada um pedia. */
  const reply = async (answer: { max_hp: number | null } | 'refuse' = { max_hp: 10 }) => {
    const bodies: LifeBody[] = [];
    for (const request of asks()) {
      const { attributes, resources } = request.request.body as LifeBody;
      bodies.push({ attributes, resources });
      if (answer === 'refuse') {
        request.flush(
          { error: { code: 'campaign_invalid', message: 'a campanha tem erros' } },
          { status: 422, statusText: 'x' },
        );
      } else {
        request.flush(answer);
      }
    }
    await app.settle();
    return bodies;
  };
  const press = async (label: string, n = 0) => {
    const found = Array.from(box(n).querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.getAttribute('aria-label') === label || b.textContent?.includes(label),
    );
    found?.click();
    await app.settle();
    await app.answer();
  };
  const saved = () => (app.validations.at(-1) as Campaign).npcs[0]?.attributes;
  return { ...app, box, reply, press, saved };
}

describe('Editor de campanhas: atributos e vida do NPC', () => {
  it('cada NPC mostra a vida que o servidor diz, e um NPC intocado fica no padrão do sistema', async () => {
    const { box, reply } = await openNpcs();
    expect(await reply({ max_hp: 10 })).toEqual([{ attributes: {}, resources: {} }]);
    expect(box().textContent).toContain('Vida');
    expect(box().textContent).toContain('10');
    expect(box().textContent).toContain('padrão do sistema');
  });

  it('os atributos do sistema aparecem com os limites, e o padrão não pede restaurar', async () => {
    const { box, reply } = await openNpcs();
    await reply();
    expect(box().textContent).toContain('Força');
    expect(box().textContent).toContain('Agilidade');
    expect(box().textContent).toContain('Mínimo: 1');
    expect(box().textContent).toContain('Máximo: 5');
    const restore = Array.from(box().querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Restaurar padrão'),
    );
    expect(restore?.getAttribute('aria-disabled')).toBe('true');
  });

  it('mudar um atributo grava só a diferença e pede a vida de novo', async () => {
    const { box, reply, press, saved } = await openNpcs();
    await reply();
    await press('Aumentar Força');
    expect(saved()).toEqual({ FOR: 3 });
    const [asked] = await reply({ max_hp: 12 });
    expect(asked).toEqual({ attributes: { FOR: 3 }, resources: {} });
    expect(box().textContent).toContain('12');
    expect(box().textContent).toContain('Diferente do padrão');
    expect(box().querySelector('dv-key-value')?.textContent).not.toContain('padrão do sistema');
  });

  it('voltar ao valor padrão tira o atributo do NPC, que volta a ser o de hoje', async () => {
    const { reply, press, saved } = await openNpcs();
    await reply();
    await press('Aumentar Força');
    await press('Diminuir Força');
    expect(saved()).toEqual({});
  });

  it('Restaurar padrão limpa todos os atributos do NPC', async () => {
    const { reply, press, saved } = await openNpcs();
    await reply();
    await press('Aumentar Força');
    await press('Diminuir Agilidade');
    expect(saved()).toEqual({ FOR: 3, AGI: 1 });
    await press('Restaurar padrão');
    expect(saved()).toEqual({});
  });

  it('o atributo mexido num NPC não muda o outro', async () => {
    const { box, reply, press, click } = await openNpcs();
    await reply();
    await press('Aumentar Força');
    expect(box().textContent).toContain('Diferente do padrão');
    await click('a[href="/c/c/roteiro/npcs/1"]');
    expect(box().textContent).not.toContain('Diferente do padrão');
  });

  it('com vida sorteada a linha diz que o valor sai ao criar a mesa', async () => {
    const { box, reply } = await openNpcs();
    await reply({ max_hp: null });
    expect(box().textContent).toContain('sorteada ao criar a mesa');
  });

  it('com a campanha em erro a vida fica indisponível, e volta ao mexer num atributo', async () => {
    const { box, reply, press } = await openNpcs();
    await reply('refuse');
    expect(box().textContent).toContain('indisponível');
    await press('Aumentar Força');
    await reply({ max_hp: 12 });
    expect(box().textContent).not.toContain('indisponível');
    expect(box().textContent).toContain('12');
  });
});
