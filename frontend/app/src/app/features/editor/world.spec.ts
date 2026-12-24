import type { Campaign } from '@contract/api_responses';
import { npc } from '@shared/game/campaign-edit';
import { addRule } from '@shared/game/rule-edit';
import { hostCampaign } from '../../testing/fixtures';
import { accessibleName, allByRole, byRole } from '../../testing/query';
import { semanticProblems } from '../../testing/semantics';
import { OK, issue, open } from './editor.testing';

const BASE = '/c/c/roteiro';
/** Vila e Floresta, com Bram e outro NPC, dois marcos: a campanha de sempre dos specs. */
const campaign: Campaign = { ...hostCampaign, id: 'c' };

/** Abre o editor num lugar e dá os atalhos do que se vê: o título da ficha, os nomes do índice, os botões por nome. */
async function openAt(path: string, options: Parameters<typeof open>[1] = {}) {
  const app = await open(`${BASE}/${path}`, { campaign, ...options });
  const inside = (selector: string) => app.root().querySelector(selector) as HTMLElement;
  const press = async (name: string | RegExp, within = 'dv-editor-page') => {
    byRole(inside(within), 'button', name)?.click();
    await app.settle();
    await app.settle(); // a navegação que o clique pede termina numa volta depois
  };
  return {
    ...app,
    press,
    inside,
    title: () => inside('.cols__open h2')?.textContent?.trim(),
    entries: () =>
      allByRole(inside('dv-editor-index nav'), 'link').map((a) => a.textContent?.trim()),
    current: () => inside('dv-editor-index [aria-current="page"]')?.textContent?.trim(),
    last: () => app.validations.at(-1) as Campaign,
  };
}

describe('Mundo: o item aberto mora no endereço', () => {
  it('a posição abre a ficha, marca o item no índice e a tela tem estrutura semântica', async () => {
    const { title, current, root } = await openAt('npcs/0');
    expect(title()).toBe('Bram');
    expect(current()).toBe('Bram');
    expect(semanticProblems(root())).toEqual([]);
  });

  it('uma posição que não existe diz isso e leva ao grupo', async () => {
    const { inside } = await openAt('npcs/99');
    expect(inside('dv-item-page').textContent).toContain('Esse item não existe mais');
    expect(byRole(inside('dv-item-page'), 'link', 'Ver NPCs')?.getAttribute('href')).toBe(
      `${BASE}/npcs`,
    );
  });

  it('mover segue com o item, e o foco fica no botão que moveu', async () => {
    const { press, router, title, answer, last } = await openAt('locais/0');
    const name = title();
    await press('Descer');
    await answer();
    expect(router.url).toBe(`${BASE}/locais/1`);
    expect(title()).toBe(name);
    expect(last().locations[1]?.name).toBe(name);
    expect(document.activeElement?.textContent).toContain('Descer');
  });

  it('remover abre o vizinho, e desfazer reabre o que saiu, no lugar dele', async () => {
    const { press, router, title, answer, last } = await openAt('npcs/0');
    const [first, second] = campaign.npcs;
    await press('Remover NPC');
    expect(title()).toBe(second?.name);
    expect(router.url).toBe(`${BASE}/npcs/0`);
    await press('Desfazer');
    await answer();
    expect(title()).toBe(first?.name);
    expect(last().npcs.map((n) => n.id)).toEqual(campaign.npcs.map((n) => n.id));
  });

  it('remover o último do grupo abre a página do grupo', async () => {
    const one = { ...campaign, npcs: campaign.npcs.slice(0, 1) };
    const { press, router, inside } = await openAt('npcs/0', { campaign: one });
    await press('Remover NPC');
    expect(router.url).toBe(`${BASE}/npcs`);
    expect(inside('dv-group-page').textContent).toContain('Ainda não há NPCs');
  });

  it('a ficha não guarda nada do item que saiu: o vizinho aparece com os próprios valores', async () => {
    const { press, inside } = await openAt('npcs/0');
    await press('Remover NPC');
    expect(inside('dv-npc-form').querySelector('input')?.value).toBe(campaign.npcs[1]?.name);
  });
});

describe('Mundo: criar', () => {
  it('o "+" do grupo cria, abre a ficha e deixa o nome selecionado, pronto para trocar', async () => {
    const { press, router, title, answer, last } = await openAt('npcs');
    await press('Criar NPC', 'dv-editor-index');
    await answer();
    expect(router.url).toBe(`${BASE}/npcs/${campaign.npcs.length}`);
    expect(title()).toBe('Novo NPC');
    const field = document.activeElement as HTMLInputElement;
    expect([field.value, field.selectionStart, field.selectionEnd]).toEqual(['Novo NPC', 0, 8]);
    expect(last().npcs).toHaveLength(campaign.npcs.length + 1);
  });

  it('criar a partir da ficha de outro item também leva o foco ao nome do novo', async () => {
    const { press, title } = await openAt('locais/0');
    await press('Criar marco', 'dv-editor-index');
    expect(title()).toBe('Novo marco');
    expect((document.activeElement as HTMLInputElement).value).toBe('Novo marco');
  });

  it('pelas ligações, o NPC nasce no local aberto, sem sair dele', async () => {
    const { press, type, router, answer, last, inside } = await openAt('locais/1');
    await press('Ligar NPC', 'dv-item-links');
    expect(document.activeElement).toBe(inside('dv-item-links input'));
    await type('dv-item-links input', 'Marta');
    byRole(inside('dv-item-links'), 'option', 'Criar “Marta”')?.click();
    await answer();
    expect(router.url).toBe(`${BASE}/locais/1`);
    expect(last().npcs.at(-1)).toMatchObject({
      name: 'Marta',
      location_id: campaign.locations[1]?.id,
    });
    expect(byRole(inside('dv-item-links'), 'link', 'Marta')).not.toBeNull();
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Ligar NPC'); // pronto para outro
  });
});

describe('Mundo: o seletor que também cria', () => {
  const pick = async (app: Awaited<ReturnType<typeof openAt>>, n: number, value: string) => {
    const select = app
      .inside('dv-item-page')
      .querySelectorAll<HTMLSelectElement>('dv-item-pick select')[n] as HTMLSelectElement;
    const option = [...select.options].find((o) => o.textContent?.includes(value));
    select.value = option?.value ?? '';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    select.dispatchEvent(new Event('input', { bubbles: true }));
    await app.settle();
  };

  it('o local que falta nasce na ficha do NPC e já fica escolhido, sem sair dela', async () => {
    const app = await openAt('npcs/0');
    await pick(app, 0, '+ Criar local');
    expect(document.activeElement).toBe(app.inside('dv-item-pick [data-new-name]'));
    await app.type('dv-item-pick [data-new-name]', 'Moinho');
    await app.press('Criar e escolher');
    await app.answer();
    expect(app.router.url).toBe(`${BASE}/npcs/0`);
    expect(app.last().locations.at(-1)?.name).toBe('Moinho');
    expect(app.last().npcs[0]?.location_id).toBe('moinho');
    expect(app.inside('dv-item-pick [data-new-name]')).toBeNull();
    expect(document.activeElement?.tagName).toBe('SELECT');
  });

  it('desistir não cria nada e a escolha volta à de antes', async () => {
    const app = await openAt('npcs/0');
    const before = app.last();
    await pick(app, 1, '+ Criar facção');
    await app.press('Cancelar');
    await app.answer();
    expect(app.last()).toEqual(before);
    const [select] = app.inside('dv-item-page').querySelectorAll('dv-item-pick select');
    expect((select as HTMLSelectElement).value).toBe(campaign.npcs[0]?.location_id);
  });

  it('nenhum local solta o NPC de onde ele estava', async () => {
    const app = await openAt('npcs/0');
    await pick(app, 0, '(nenhum)');
    await app.answer();
    expect(app.last().npcs[0]?.location_id).toBeNull();
  });
});

describe('Mundo: a ficha do NPC', () => {
  const advanced = (root: HTMLElement) =>
    [...root.querySelectorAll('details')].find((d) =>
      d.querySelector('summary')?.textContent?.includes('Mais opções'),
    );

  it('o que é menos usado começa recolhido', async () => {
    const calm = await openAt('npcs/0');
    expect(advanced(calm.root())?.open).toBe(false);
  });

  it('com um erro lá dentro, já abre', async () => {
    const { root } = await openAt('npcs/0', {
      report: { ...OK, ok: false, errors: [issue('npcs.0.weapon_id', 'arma não existe')] },
    });
    expect(advanced(root())?.open).toBe(true);
  });
});

describe('Mundo: índice', () => {
  it('a busca acha na campanha inteira e leva ao item, mesmo o da outra aba', async () => {
    const { type, entries, inside, settle, click } = await openAt('npcs/0');
    await type('dv-editor-index input', 'bram');
    await settle();
    expect(entries()).toContain('Bram');
    expect(entries().some((e) => e?.startsWith('Locais'))).toBe(false);
    await type('dv-editor-index input', 'nada disso');
    expect(inside('dv-editor-index').textContent).toContain('Nada com “nada disso”');
    byRole(inside('dv-editor-index'), 'button', 'Limpar a busca')?.click();
    await settle();
    await click(`dv-editor-index a[href="${BASE}/locais"]`);
    expect(inside('dv-group-page')).not.toBeNull();
  });

  it('um item com erro do servidor é marcado, pelo campo ou por quem a frase cita', async () => {
    const { inside } = await openAt('npcs/0', {
      report: {
        ...OK,
        ok: false,
        errors: [
          issue('npcs.1.location_id', 'local não existe'),
          issue('', 'algo de Bram', { about: [{ kind: 'npc', id: campaign.npcs[0]?.id ?? '' }] }),
        ],
      },
    });
    const names = allByRole(inside('dv-editor-index .items'), 'link').map(accessibleName);
    expect(names).toEqual(campaign.npcs.map((n) => expect.stringMatching(`${n.name}.*com erro`)));
  });

  it('trocar de aba e voltar mantém o item aberto', async () => {
    const { root, settle, router, title } = await openAt('npcs/1');
    const tab = async (name: string) => {
      byRole(root(), 'tab', name)?.click();
      await settle();
      await settle();
    };
    await tab('Lógica');
    expect(router.url).toBe(`${BASE}/regras`);
    await tab('Mundo');
    expect(router.url).toBe(`${BASE}/npcs/1`);
    expect(title()).toBe(campaign.npcs[1]?.name);
  });
});

describe('Mundo: trocar de item não leva nada do anterior', () => {
  it('o nome que se escrevia nas ligações não vai para o item seguinte', async () => {
    const { press, type, click, inside } = await openAt('npcs/0');
    await press('Ligar fato', 'dv-item-links');
    await type('dv-item-links input', 'Segredo do primeiro');
    await click(`dv-editor-index a[href="${BASE}/npcs/1"]`);
    expect(inside('dv-item-links input')).toBeNull();
  });

  it('o erro de identificador fica no item em que aconteceu', async () => {
    const { click, inside, settle } = await openAt('npcs/0');
    const id = inside('dv-npc-form').querySelectorAll<HTMLInputElement>('input[type="text"]')[1];
    (id as HTMLInputElement).value = campaign.npcs[1]?.id ?? '';
    id?.dispatchEvent(new Event('change'));
    await settle();
    expect(inside('dv-npc-form').textContent).toContain('Já existe outro item');
    await click(`dv-editor-index a[href="${BASE}/npcs/1"]`);
    expect(inside('dv-npc-form').textContent).not.toContain('Já existe outro item');
  });

  it('o mesmo campo acha um item que já existe e o liga', async () => {
    const { inside, press, type, answer, last, settle } = await openAt('locais/1');
    const name = campaign.npcs[0]?.name ?? '';
    await press('Ligar NPC', 'dv-item-links');
    await type('dv-item-links input', name.slice(0, 3).toLowerCase());
    byRole(inside('dv-item-links'), 'option', name)?.click();
    await settle();
    await answer();
    expect(last().npcs[0]?.location_id).toBe(campaign.locations[1]?.id);
    expect(last().npcs).toHaveLength(campaign.npcs.length); // ligou, não criou
    expect(inside('dv-item-links input')).toBeNull();
  });

  it('um grupo grande mostra os cinco primeiros e diz quantos faltam', async () => {
    const crowd = Array.from({ length: 12 }, (_, i) => ({
      ...npc(`n${i}`, `Aldeão ${i}`),
      location_id: campaign.locations[1]?.id ?? null,
    }));
    const { inside, press } = await openAt('locais/1', {
      campaign: { ...campaign, npcs: [...campaign.npcs, ...crowd] },
    });
    const here = () => inside('dv-item-links [data-group="here"]');
    expect(allByRole(here(), 'link')).toHaveLength(5);
    expect(here().querySelector('h3')?.textContent).toMatch(/NPCs aqui\s+1[2-4]/);
    await press(/^Mostrar mais/, 'dv-item-links');
    expect(allByRole(here(), 'link').length).toBeGreaterThanOrEqual(12);
    await press('Mostrar menos', 'dv-item-links');
    expect(allByRole(here(), 'link')).toHaveLength(5);
  });
});

describe('Mundo: desligar', () => {
  it('o × tira a ligação sem remover o item, e desfazer a devolve', async () => {
    const { press, inside, answer, last, router } = await openAt('npcs/0');
    const place = campaign.locations.find((l) => l.id === campaign.npcs[0]?.location_id);
    await press(`Desligar ${place?.name}`, 'dv-item-links');
    await answer();
    expect(last().npcs[0]?.location_id).toBeNull();
    expect(last().locations).toHaveLength(campaign.locations.length);
    expect(inside('dv-item-links').contains(document.activeElement)).toBe(true);
    await press('Desfazer');
    await answer();
    expect(last().npcs[0]?.location_id).toBe(place?.id);
    expect(router.url).toBe(`${BASE}/npcs/0`);
  });
});

describe('Mundo: grupos do índice e a coluna do celular', () => {
  it('abrir um grupo pela seta e entrar num item dele mantém o grupo aberto', async () => {
    const { press, click, current } = await openAt('locais/0');
    await press('Mostrar NPCs');
    await click(`dv-editor-index a[href="${BASE}/npcs/1"]`);
    expect(current()).toBe(campaign.npcs[1]?.name);
  });

  it('recolher o grupo do item aberto vale até entrar em outro item dele', async () => {
    const { press, inside, click } = await openAt('npcs/0');
    await press('Recolher NPCs');
    expect(inside('dv-editor-index .items')).toBeNull();
    await click(`dv-item-links a[href="${BASE}/locais/0"]`);
    await click(`dv-item-links a[href="${BASE}/npcs/0"]`);
    expect(inside('dv-editor-index .items [aria-current="page"]')).not.toBeNull();
  });

  it('do índice se volta à página da Lógica já aberta, mesmo sem mudar de endereço', async () => {
    const { press, inside, click } = await openAt('recursos');
    await press('Índice');
    expect(inside('.cols--index')).not.toBeNull();
    await click(`dv-editor-index a[href="${BASE}/recursos"]`);
    expect(inside('.cols--index')).toBeNull();
  });

  it('remover o último item leva o foco ao título da página do grupo', async () => {
    const one = { ...campaign, npcs: campaign.npcs.slice(0, 1) };
    const { press, inside } = await openAt('npcs/0', { campaign: one });
    await press('Remover NPC');
    expect(document.activeElement).toBe(inside('dv-group-page h2'));
  });
});

describe('Mundo: só leitura', () => {
  it('a Lógica também não se edita', async () => {
    const { inside } = await openAt('regras/0', {
      campaign: addRule(campaign, { skills: [], publicResources: [], items: [] }),
      list: [{ id: 'c', title: 'C', writable: false }],
    });
    expect(inside('dv-item-page fieldset').matches(':disabled')).toBe(true);
    expect(byRole(inside('dv-item-page'), 'button', /^\+/)).toBeNull();
  });

  it('com mesa usando a campanha os campos não se editam, e as ligações só levam', async () => {
    const { inside } = await openAt('locais/0', {
      list: [{ id: 'c', title: 'C', writable: false }],
    });
    expect(inside('dv-item-page fieldset').matches(':disabled')).toBe(true);
    expect(byRole(inside('dv-item-links'), 'button', /^(Ligar|Desligar)/)).toBeNull();
    expect(byRole(inside('dv-editor-index'), 'button', /^Criar/)).toBeNull();
    expect(allByRole(inside('dv-item-links'), 'link').length).toBeGreaterThan(0);
  });
});

describe('Mundo: o mapa', () => {
  const card = (root: HTMLElement, name: string | undefined) =>
    byRole(root.querySelector('dv-world-map') as HTMLElement, 'button', new RegExp(`^${name}`));

  it('é outra vista do mesmo item: escolher um cartão abre a ficha ao lado, e a lista volta', async () => {
    const { press, inside, router, settle, title } = await openAt('locais/0');
    await press('Mapa');
    expect(inside('dv-editor-index')).toBeNull();
    expect(card(inside('.cols'), campaign.locations[0]?.name)?.getAttribute('aria-current')).toBe(
      'true',
    );
    card(inside('.cols'), campaign.locations[1]?.name)?.click();
    await settle();
    await settle();
    expect(router.url).toBe(`${BASE}/locais/1`);
    expect(title()).toBe(campaign.locations[1]?.name);
    await press('Lista');
    expect(inside('dv-editor-index')).not.toBeNull();
  });

  it('segue o item aberto: um marco mostra a trama', async () => {
    const { press, inside } = await openAt('marcos/0');
    await press('Mapa');
    expect(byRole(inside('dv-world-map'), 'button', 'Trama')?.getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(card(inside('.cols'), campaign.beats[1]?.title)).not.toBeNull();
  });

  it('cria um local dali, com o nome selecionado, sem sair do mapa', async () => {
    const { press, inside, answer, last } = await openAt('locais/0');
    await press('Mapa');
    await press('Local', 'dv-world-map');
    expect((document.activeElement as HTMLInputElement).value).toBe('Novo local');
    await answer();
    expect(last().locations.at(-1)?.name).toBe('Novo local');
    expect(inside('dv-world-map').textContent).toContain('Sem caminho até aqui');
  });

  it('ligar não tira os cartões do lugar, e "Organizar" volta à arrumação calculada', async () => {
    const { press, inside, answer } = await openAt('locais/0');
    await press('Mapa');
    const map = () => inside('dv-world-map');
    const spots = () =>
      [...map().querySelectorAll<HTMLElement>('button[style]')].map((b) => b.style.cssText);
    const organize = () => byRole(map(), 'button', 'Organizar');
    await press('Local', 'dv-world-map');
    await answer();
    const before = spots();
    expect(organize()?.getAttribute('aria-disabled')).toBe('true');

    const links = inside('dv-item-links');
    byRole(links, 'button', 'Ligar local')?.click();
    await answer();
    const field = links.querySelector('input') as HTMLInputElement;
    field.value = campaign.locations[0]?.name ?? '';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    await answer();
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await answer();
    expect(card(inside('.cols'), 'Novo local')?.textContent).toContain('Liga-se a');
    expect(spots()).toEqual(before);
    await press('Organizar', 'dv-world-map');
    expect(spots()).not.toEqual(before);
    expect(organize()?.getAttribute('aria-disabled')).toBe('true');
  });

  it('andar pelo mapa não muda a campanha', async () => {
    const { press, inside, validations, answer, settle, text } = await openAt('locais/0');
    const count = validations.length;
    await press('Mapa');
    await press('Trama', 'dv-world-map');
    await press('Locais', 'dv-world-map');
    card(inside('.cols'), campaign.locations[1]?.name)?.click();
    await settle();
    await answer();
    expect(validations.length).toBe(count);
    expect(text()).not.toContain('Não gravado');
  });

  it('só para ler, o mapa se vê e não cria nem liga', async () => {
    const { press, inside } = await openAt('locais/0', {
      list: [{ id: 'c', title: 'C', writable: false }],
    });
    await press('Mapa');
    expect(byRole(inside('dv-world-map'), 'button', 'Local')).toBeNull();
    expect(byRole(inside('dv-world-map'), 'button', 'Ligar')).toBeNull();
  });
});
