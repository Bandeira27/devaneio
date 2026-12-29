import { expect, test, type Page } from '@playwright/test';

/** O editor com o servidor de verdade: montar uma cena inteira sem sair do Mundo, finalizar e reabrir. */

const index = (page: Page) => page.getByRole('navigation', { name: 'Índice da campanha' });
const links = (page: Page) => page.getByRole('complementary', { name: 'Ligações do item' });

/** Cria um item ligado ao que está aberto, pelo grupo de ligações. */
async function createLinked(page: Page, one: string, name: string): Promise<void> {
  await links(page)
    .getByRole('button', { name: `Ligar ${one}` })
    .first()
    .click();
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
  await expect(links(page).getByRole('link', { name })).toBeVisible();
}

test('monta local, NPC, fato e marco com condição sem sair do Mundo, finaliza e reabre igual', async ({
  page,
}) => {
  const title = `Cena ${Date.now()}`;
  await page.goto('/#/c/nova/roteiro');
  await page.getByLabel('Título').fill(title);

  // O "+" abre a ficha com o nome selecionado: digitar já o troca.
  await index(page).getByRole('button', { name: 'Criar local' }).click();
  await expect(page.getByLabel('Nome', { exact: true })).toBeFocused();
  await page.keyboard.type('Moinho');
  await expect(page.getByRole('heading', { name: 'Moinho' })).toBeVisible();
  await createLinked(page, 'NPC', 'Marta');
  await createLinked(page, 'fato', 'Marta esconde a chave.');

  await index(page).getByRole('button', { name: 'Criar marco' }).click();
  await expect(page.getByLabel('Título')).toBeFocused();
  await page.keyboard.type('A chegada');
  await page.getByText('Quando começa').click();
  // A linha do roteiro se escreve: o nome do local já traz a condição pronta.
  await page.getByRole('button', { name: '+ condição' }).first().click();
  await page.keyboard.type('moinho');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Lugar: Moinho' })).toBeVisible();

  await expect(page.getByRole('tab', { name: 'Mundo' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: 'Finalizar campanha' }).click();
  await expect(page.getByText('Finalizada', { exact: true })).toBeVisible();
  // Finalizar troca o `nova` do endereço pelo id e o marco segue aberto.
  await expect(page).toHaveURL(/\/c\/cena-\d+\/roteiro\/marcos\/0$/);

  await page.reload();
  await expect(page.getByRole('heading', { name: 'A chegada' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Lugar: Moinho' })).toBeVisible();
  await index(page)
    .getByRole('link', { name: /^Locais/ })
    .click();
  await index(page).getByRole('link', { name: 'Moinho' }).click();
  await expect(links(page).getByRole('link', { name: 'Marta', exact: true })).toBeVisible();
  await expect(links(page).getByRole('link', { name: 'Marta esconde a chave.' })).toBeVisible();
  await expect(links(page).getByRole('link', { name: 'A chegada' })).toBeVisible(); // citado em
});

test('abrir uma campanha finalizada não a muda: não há o que finalizar', async ({ page }) => {
  // Uma cópia só deste teste: a original fica só para leitura assim que outro teste cria uma mesa com ela.
  await page.goto('/');
  const id = `copia-${Date.now()}`;
  const created = await page.evaluate(async (copy) => {
    const original = await (await fetch('/editor/campaigns/sombra-do-vale')).json();
    const response = await fetch('/editor/campaigns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ campaign: { ...original, id: copy } }),
    });
    return response.status;
  }, id);
  expect(created).toBe(201);
  await page.goto(`/#/c/${id}/roteiro/npcs/0`);
  await expect(page.getByText('Finalizada', { exact: true })).toBeVisible();
  for (const group of ['Locais', 'Marcos', 'Fatos']) {
    await index(page)
      .getByRole('link', { name: new RegExp(`^${group}`) })
      .click();
    await index(page).locator('.items a').first().click();
    await expect(page.locator('dv-item-page h2')).toBeVisible();
  }
  await expect(page.getByText('Rascunho', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Finalizar campanha' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
});

test('monta uma regra e uma ação só pelo teclado, desfaz, finaliza e reabre igual', async ({
  page,
}) => {
  const lines = (name: string) => page.getByRole('list', { name });
  const line = (name: string, n: number) =>
    lines(name).getByRole('button', { name: new RegExp(`^Linha ${n}(,|$)`) });
  const write = async (text: string) => {
    await page.keyboard.press('Enter');
    await page.keyboard.type(text);
    await page.keyboard.press('Enter');
  };
  await page.goto('/#/c/nova/roteiro');
  await page.getByLabel('Título').fill(`Regras ${Date.now()}`);

  await index(page).getByRole('button', { name: 'Criar NPC' }).click();
  await expect(page.getByLabel('Nome', { exact: true })).toBeFocused();
  await page.keyboard.type('Bram');
  await page.getByRole('tab', { name: 'Lógica' }).click();
  await index(page).getByRole('button', { name: 'Criar regra' }).click();
  await expect(page.getByLabel(/^Nome/)).toBeFocused();
  await page.keyboard.type('Vingança');

  const rule = 'Roteiro da regra';
  await line(rule, 2).focus(); // o "se"
  await write('bram caido');
  await expect(lines(rule)).toContainText('estiver caído');
  await line(rule, 5).focus(); // o efeito com que a regra nasce
  await write('dano 1d4');
  await expect(lines(rule).getByRole('combobox', { name: 'Quanto' })).toHaveCount(2);
  await line(rule, 5).focus();
  await page.keyboard.press('Backspace');
  await expect(lines(rule).getByRole('combobox', { name: 'Quanto' })).toHaveCount(1);
  await expect(lines(rule).getByRole('combobox', { name: 'Quanto' })).toHaveValue('1d4');
  await page.keyboard.press('Control+z');
  await expect(lines(rule).getByRole('combobox', { name: 'Quanto' })).toHaveCount(2);

  // Enquanto confere no servidor, nada sai do lugar.
  const top = async () => (await lines(rule).boundingBox())?.y;
  const before = await top();
  await lines(rule)
    .getByRole('button', { name: /^Quem:/ })
    .first()
    .click();
  await page.getByRole('menuitemradio', { name: 'cada NPC do local' }).click();
  for (let i = 0; i < 15; i++) {
    expect(await top()).toBe(before);
    await page.waitForTimeout(60);
  }
  await page.getByRole('button', { name: 'Desfazer' }).click();
  // Outro Ctrl+Z seguido continua valendo: o foco não se perdeu com a linha que saiu.
  await page.keyboard.press('Control+z');
  await expect(lines(rule).getByRole('combobox', { name: 'Quanto' })).toHaveCount(1);
  // Com a linha em branco aberta, o clique noutro convite abre o outro.
  await lines(rule).getByRole('button', { name: '+ condição' }).click();
  await lines(rule).getByRole('button', { name: '+ efeito' }).click();
  await expect(page.getByRole('listbox', { name: 'Sugestões' })).toContainText('Dar dano');
  await page.keyboard.press('Escape');

  await index(page).getByRole('button', { name: 'Criar ação' }).click();
  await expect(page.getByLabel(/^Nome/)).toBeFocused();
  await page.keyboard.type('Benzer');
  const action = 'Roteiro da ação';
  await line(action, 2).focus();
  await write('testa');
  await line(action, 4).focus(); // o "se passar" do teste
  await write('quem usa recupera 2');
  await expect(lines(action)).toContainText('recupera');

  await page.getByRole('button', { name: 'Finalizar campanha' }).click();
  await expect(page.getByText('Finalizada', { exact: true })).toBeVisible();
  await page.reload();
  await expect(lines(action)).toContainText('recupera');
  await index(page)
    .getByRole('link', { name: /^Regras/ })
    .click();
  await index(page).getByRole('link', { name: 'Vingança' }).click();
  await expect(line(rule, 5)).toBeVisible();
  await expect(lines(rule)).toContainText('estiver caído');
  await expect(page.getByText('Finalizada', { exact: true })).toBeVisible(); // reabrir não muda nada
});

test('no celular mostra uma coluna por vez, e salvar fica ao alcance', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/c/sombra-do-vale/roteiro/npcs');
  await expect(index(page)).toBeVisible();
  await index(page).locator('.items a').first().click();
  await expect(page.locator('dv-npc-form')).toBeVisible();
  await expect(index(page)).toBeHidden();
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await expect(page.getByRole('button', { name: 'Salvar', exact: true })).toBeInViewport();
  await page.getByRole('button', { name: 'Índice' }).click();
  await expect(index(page)).toBeVisible();
  await expect(page.locator('dv-npc-form')).toBeHidden();
});

test('trocar de aba ou de item não cobre a tela nem vira a página; sair do editor, sim', async ({
  page,
}) => {
  /** Conta, durante uma ação, os quadros com a chave e as páginas viradas (`dv-page-in`). */
  const during = async (act: () => Promise<void>) => {
    await page.evaluate(() => {
      const seen = { key: 0, turned: 0, done: false };
      Object.assign(window, { seen });
      const look = () => {
        seen.key += document.querySelector('.shell__cover') === null ? 0 : 1;
        seen.turned += document
          .getAnimations()
          .filter((a) => (a as CSSAnimation).animationName === 'dv-page-in').length;
        if (!seen.done) {
          requestAnimationFrame(look);
        }
      };
      look();
    });
    await act();
    return page.evaluate(() => {
      const { seen } = window as unknown as {
        seen: { key: number; turned: number; done: boolean };
      };
      seen.done = true;
      return { key: seen.key > 0, turned: seen.turned > 0 };
    });
  };
  await page.goto('/#/c/sombra-do-vale/roteiro/npcs/0');
  await expect(page.locator('dv-npc-form')).toBeVisible();
  await expect(page.locator('.shell__cover')).toHaveCount(0);

  const inside = await during(async () => {
    await page.getByRole('tab', { name: 'Lógica' }).click();
    await expect(page.locator('dv-rules-section')).toBeVisible();
    await page.getByRole('tab', { name: 'Mundo' }).click();
    await expect(page.locator('dv-npc-form')).toBeVisible();
    await index(page).locator('.items a').nth(1).click();
    await expect(page).toHaveURL(/npcs\/1$/);
  });
  expect(inside).toEqual({ key: false, turned: false });

  const leaving = await during(async () => {
    await page.goto('/#/');
    await expect(page.locator('dv-npc-form')).toHaveCount(0);
  });
  expect(leaving.key).toBe(true);
});

test('no mapa, cria um local, liga com dois cliques, desfaz, liga pelo teclado, grava e reabre', async ({
  page,
}) => {
  const map = page.locator('dv-world-map');
  const card = (name: string) => map.getByRole('button', { name: new RegExp(`^${name}`) });
  const link = map.getByRole('button', { name: 'Ligar', exact: true });
  await page.goto('/#/c/nova/roteiro');
  await page.getByLabel('Título').fill(`Mapa ${Date.now()}`);
  await page.getByRole('button', { name: 'Mapa' }).click();
  // A campanha nova já tem um local, o começo; o que se cria fica sem caminho até ele.
  await map.getByRole('button', { name: 'Local', exact: true }).click();
  await expect(page.getByLabel('Nome', { exact: true })).toBeFocused();
  await page.keyboard.type('Moinho');
  await expect(card('Moinho')).toBeVisible();
  await expect(map.getByText('Sem caminho até aqui')).toBeVisible();

  await link.click(); // o Moinho, aberto, é o primeiro
  await card('Início').click();
  await expect(card('Moinho')).toHaveAccessibleName(/Liga-se a Início/);
  await expect(map.getByText('Sem caminho até aqui')).toHaveCount(0);
  await page.getByRole('button', { name: 'Desfazer' }).click();
  await expect(card('Moinho')).not.toHaveAccessibleName(/Liga-se/);

  // O mesmo só pelo teclado: o foco vai ao mapa, e a seta, ao outro cartão.
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(card('Moinho')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(card('Início')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(card('Moinho')).toHaveAccessibleName(/Liga-se a Início/);

  await page.getByRole('button', { name: 'Finalizar campanha' }).click();
  await expect(page.getByText('Finalizada', { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Mapa' }).click();
  await expect(card('Início')).toHaveAccessibleName(/Liga-se a Moinho/);
  await expect(page.getByText('Rascunho', { exact: true })).toHaveCount(0);
});

test('escolher um cartão do mapa não faz a página pular; no celular, ela vai à ficha', async ({
  page,
}) => {
  /** As alturas de rolagem por que a página passa, quadro a quadro, depois de escolher o cartão. */
  const scrolls = async (name: string) => {
    const seen = page.evaluate(
      () =>
        new Promise<number[]>((done) => {
          const tops = [Math.round(scrollY)];
          let frames = 0;
          const look = () => {
            if (tops.at(-1) !== Math.round(scrollY)) {
              tops.push(Math.round(scrollY));
            }
            if (++frames < 40) {
              requestAnimationFrame(look);
            } else {
              done(tops);
            }
          };
          look();
        }),
    );
    await page
      .locator('dv-world-map')
      .getByRole('button', { name: new RegExp(`^${name}`) })
      .click();
    return seen;
  };
  await page.setViewportSize({ width: 1366, height: 650 });
  await page.goto('/#/c/nova/roteiro');
  await page.getByRole('button', { name: 'Mapa' }).click();
  expect(await scrolls('Início')).toEqual([0]); // abre a ficha ao lado
  expect(await scrolls('Início')).toEqual([0]); // e de novo, já aberta

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/c/sombra-do-vale/roteiro');
  await page.getByRole('button', { name: 'Mapa' }).click();
  expect((await scrolls('Vila de Pedra Alta')).length).toBeLessThanOrEqual(2); // um movimento só
  await expect(page.locator('dv-item-page h2').first()).toBeInViewport();
});

test('monta e testa uma regra com "se falhar" e "senão", e ela acontece igual na mesa', async ({
  page,
}) => {
  test.setTimeout(60_000); // monta, grava e joga dois turnos, e a mesa conta a história no ritmo de quem lê
  // Uma cópia só deste teste: a original fica só para leitura assim que outro teste cria uma mesa com ela.
  await page.goto('/');
  const id = `teste-${Date.now()}`;
  await page.evaluate(async (copy) => {
    const original = await (await fetch('/editor/campaigns/sombra-do-vale')).json();
    await fetch('/editor/campaigns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ campaign: { ...original, id: copy, title: copy, rules: [] } }),
    });
  }, id);
  await page.goto(`/#/c/${id}/roteiro/regras`);
  await index(page).getByRole('button', { name: 'Criar regra' }).click();
  await expect(page.getByLabel(/^Nome/)).toBeFocused();
  await page.keyboard.type('Raízes');

  const lines = page.getByRole('list', { name: 'Roteiro da regra' });
  const line = (n: number) => lines.getByRole('button', { name: new RegExp(`^Linha ${n}(,|$)`) });
  const invite = async (name: string, text: string) => {
    await lines.getByRole('button', { name, exact: true }).press('Enter');
    await page.keyboard.type(text);
    await page.keyboard.press('Enter');
  };
  await expect(lines).toContainText('o grupo for para'); // é como toda regra nasce
  await invite('+ condição', 'turno 1');
  await line(4).focus(); // o "então": o teste entra antes do efeito com que a regra nasce
  await page.keyboard.press('Enter');
  await page.keyboard.type('cada personagem testa lutar');
  await page.keyboard.press('Enter');
  await expect(lines).toContainText('se passar: (nada acontece)');
  await invite('+ efeito, se falhar', 'quem testou dano 1');
  await invite('+ efeito, se passar', 'quem testou dano 1');
  await expect(lines).toContainText('quem testou');
  await invite('+ senão', 'cada personagem dano 2');
  await expect(lines).toContainText('senão');
  await expect(lines.getByRole('button', { name: '+ senão', exact: true })).toHaveCount(0);

  // O teste da regra, ali mesmo, já diz o que a mesa vai mostrar mais adiante.
  await page.getByText('Testar esta regra').click();
  const trial = page.locator('dv-rule-trial');
  await expect(trial).toContainText('Roda o senão');
  await expect(trial).toContainText('está no turno 0');
  await expect(trial).toContainText('sofre 2 de dano');
  await trial.getByRole('button', { name: 'Aumentar Turno' }).click();
  await expect(trial).toContainText('Dispara');
  await expect(trial).toContainText('testa Lutar');
  await expect(trial).toContainText('sofre 1 de dano');

  await page.getByRole('button', { name: 'Finalizar campanha' }).click();
  await expect(page.getByText('Finalizada', { exact: true })).toBeVisible();
  await page.reload();
  await expect(lines).toContainText('testa');
  await expect(lines).toContainText('senão');
  await expect(page.getByText('Rascunho', { exact: true })).toHaveCount(0);

  await page.goto(`/#/c/${id}/nova-mesa`);
  await page.getByLabel('Seu nome').fill('Ana');
  await page.getByRole('button', { name: 'Criar mesa' }).click();
  await page.getByLabel('Nome do personagem').fill('Mira');
  await page.getByRole('button', { name: 'Salvar e ir para a sala' }).click();
  await page.getByRole('button', { name: 'Iniciar campanha' }).click();
  const story = page.getByRole('region', { name: 'A história' });
  await expect(story).toContainText('A partida começou.');
  const go = async (place: string) => {
    await page.getByRole('button', { name: 'Ir', exact: true }).click();
    await page.getByRole('button', { name: `Ir para ${place}` }).click();
  };
  // No turno 0 a condição não vale: roda o "senão", sem teste nenhum.
  await go('Floresta Cinzenta');
  await expect(story).toContainText('Mira sofre 2 de dano', { timeout: 20_000 });
  await expect(story).not.toContainText('Mira testa');
  // No turno 1 vale: a mesa vê a rolagem de Mira e o que veio dela, passando ou falhando.
  await expect(story).toContainText('Fim do turno 0', { timeout: 20_000 });
  await go('Vila de Pedra Alta');
  await expect(story).toContainText('Mira testa Lutar', { timeout: 20_000 });
  await expect(story).toContainText('Mira sofre 1 de dano', { timeout: 20_000 });
});

test('escreve condições de item, humor, fato, marco e atributo, testa, e a regra dispara na mesa', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.goto('/');
  const id = `condicoes-${Date.now()}`;
  const response = await page.evaluate(async (copy) => {
    const original = await (await fetch('/editor/campaigns/sombra-do-vale')).json();
    const rule = {
      id: 'corda',
      name: 'A corda',
      on: { event: 'move' },
      do: [{ effect: 'damage', target: 'each_character', amount: '2' }],
    };
    const campaign = { ...original, id: copy, title: copy, rules: [rule], starting_kit: ['Corda'] };
    const saved = await fetch('/editor/campaigns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ campaign }),
    });
    return saved.status;
  }, id);
  expect(response).toBeLessThan(300);
  await page.goto(`/#/c/${id}/roteiro/regras/0`);
  const lines = page.getByRole('list', { name: 'Roteiro da regra' });
  const write = async (text: string, line: string) => {
    await lines.getByRole('button', { name: '+ condição', exact: true }).press('Enter');
    await page.keyboard.type(text);
    await page.keyboard.press('Enter');
    await expect(lines).toContainText(line);
  };
  await write('algum corda', 'carregar');
  await write('bram nao hostil', 'não estiver hostil');
  await write('lider ainda nao', 'ainda não tiver sido revelado');
  await write('confronto nao andamento', 'não estiver em andamento');
  await write('algum forca pelo menos 0', 'Força');

  await page.getByText('Testar esta regra').click();
  const trial = page.locator('dv-rule-trial');
  await expect(trial).toContainText('alguém carrega');
  await expect(trial).toContainText('Dispara');
  await trial.getByLabel('Humor de Bram').selectOption({ label: 'Hostil' });
  await expect(trial).toContainText('Não dispara');

  await page.getByRole('button', { name: 'Finalizar campanha' }).click();
  await expect(page.getByText('Finalizada', { exact: true })).toBeVisible();
  await page.reload();
  await expect(lines).toContainText('ainda não tiver sido revelado');

  await page.goto(`/#/c/${id}/nova-mesa`);
  await page.getByLabel('Seu nome').fill('Ana');
  await page.getByRole('button', { name: 'Criar mesa' }).click();
  await page.getByLabel('Nome do personagem').fill('Mira');
  await page.getByRole('button', { name: 'Salvar e ir para a sala' }).click();
  await page.getByRole('button', { name: 'Iniciar campanha' }).click();
  const story = page.getByRole('region', { name: 'A história' });
  await expect(story).toContainText('A partida começou.');
  await expect(story).toContainText('Marco ativado: Chegada à vila'); // a abertura acabou de ser contada
  await page.getByRole('button', { name: 'Ir', exact: true }).click();
  await page.getByRole('button', { name: 'Ir para Floresta Cinzenta' }).click();
  await expect(story).toContainText('Mira sofre 2 de dano', { timeout: 20_000 });
});

test('para no meio com um erro, continua pela tela Rascunhos, finaliza e apaga outro', async ({
  page,
}) => {
  const title = `Rascunho ${Date.now()}`;
  const row = page
    .getByRole('list', { name: 'Rascunhos' })
    .getByRole('listitem')
    .filter({ hasText: title });
  const toDrafts = () => page.getByRole('link', { name: /^Rascunhos/ }).click();

  await page.goto('/#/c/nova/roteiro');
  await page.getByLabel('Título').fill(title);
  await page.getByText('Mais opções').click();
  await page.getByLabel('Identificador').fill('Não Serve'); // com isto não dá para finalizar
  await expect(page.getByText('1 erro', { exact: true })).toBeVisible();
  await expect(page.getByText(/^Rascunho salvo às/)).toBeVisible({ timeout: 10_000 }); // sozinho

  // Recarregar volta ao mesmo rascunho, e não a uma campanha em branco.
  await page.reload();
  await expect(page.getByLabel('Título')).toHaveValue(title);

  // De dentro do editor, a barra lateral leva à lista.
  await toDrafts();
  await expect(page.getByRole('heading', { name: 'Rascunhos', level: 1 })).toBeVisible();
  await row.getByRole('link', { name: /^Continuar o rascunho/ }).click();
  await expect(page.getByLabel('Título')).toHaveValue(title);

  // Sair logo depois de escrever salva antes, sem perguntar.
  await page.getByLabel('Título').fill(`${title} de novo`);
  await toDrafts();
  await expect(row).toContainText('de novo');
  await expect(row).toContainText('Campanha nova');
  await expect(row).toContainText('1 erro');

  await row.getByRole('link', { name: /^Continuar o rascunho/ }).click();
  await expect(page.getByLabel('Título')).toHaveValue(`${title} de novo`);
  await page.getByLabel('Premissa').fill('Um farol que se acende sozinho.');
  await page.getByLabel('Identificador').fill(`rascunho-${Date.now()}`);
  await page.getByRole('button', { name: 'Finalizar campanha' }).click();
  await expect(page.getByText('Finalizada', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/c\/rascunho-\d+\/roteiro$/);
  await toDrafts();
  await expect(page.getByRole('heading', { name: 'Rascunhos', level: 1 })).toBeVisible();
  await expect(row).toHaveCount(0); // finalizar apagou o rascunho
  await page.getByRole('link', { name: 'Campanhas', exact: true }).first().click();

  // Mudar a campanha finalizada cria outro rascunho, que ela abre direto; apagá-lo a deixa como estava.
  await page
    .getByRole('main')
    .getByRole('link', { name: new RegExp(title) })
    .click();
  await page.getByRole('link', { name: 'Editor', exact: true }).click();
  await page.getByLabel('Premissa').fill('Mudei de ideia.');
  await page.getByRole('button', { name: 'Salvar rascunho' }).click();
  await expect(page.getByText('Rascunho salvo.', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Premissa')).toHaveValue('Mudei de ideia.');
  await toDrafts();
  await row.getByRole('button', { name: /^Apagar o rascunho/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Apagar' }).click();
  await expect(row).toHaveCount(0);
  await page.getByRole('link', { name: 'Campanhas', exact: true }).first().click();
  await page
    .getByRole('main')
    .getByRole('link', { name: new RegExp(title) })
    .click();
  await page.getByRole('link', { name: 'Editor', exact: true }).click();
  await expect(page.getByLabel('Premissa')).toHaveValue('Um farol que se acende sozinho.');
});
