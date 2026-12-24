import { expect, test, type Page } from '@playwright/test';

/** O editor com o servidor de verdade: montar uma cena inteira sem sair do Mundo, gravar e reabrir. */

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

test('monta local, NPC, fato e marco com condição sem sair do Mundo, grava e reabre igual', async ({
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
  await page.getByRole('button', { name: 'Criar campanha' }).click();
  await expect(page.getByText('Gravado', { exact: true })).toBeVisible();
  // Gravar troca o `nova` do endereço pelo id e o marco segue aberto.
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

test('abrir uma campanha gravada não a muda: não há o que gravar', async ({ page }) => {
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
  await expect(page.getByText('Sem erros')).toBeVisible();
  for (const group of ['Locais', 'Marcos', 'Fatos']) {
    await index(page)
      .getByRole('link', { name: new RegExp(`^${group}`) })
      .click();
    await index(page).locator('.items a').first().click();
    await expect(page.locator('dv-item-page h2')).toBeVisible();
  }
  await expect(page.getByText('Não gravado')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Gravar' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
});

test('monta uma regra e uma ação só pelo teclado, desfaz, grava e reabre igual', async ({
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

  await page.getByRole('button', { name: 'Criar campanha' }).click();
  await expect(page.getByText('Gravado', { exact: true })).toBeVisible();
  await page.reload();
  await expect(lines(action)).toContainText('recupera');
  await index(page)
    .getByRole('link', { name: /^Regras/ })
    .click();
  await index(page).getByRole('link', { name: 'Vingança' }).click();
  await expect(line(rule, 5)).toBeVisible();
  await expect(lines(rule)).toContainText('estiver caído');
  await expect(page.getByText('Sem erros')).toBeVisible(); // reabrir não muda nada
});

test('no celular mostra uma coluna por vez, e gravar fica ao alcance', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/c/sombra-do-vale/roteiro/npcs');
  await expect(index(page)).toBeVisible();
  await index(page).locator('.items a').first().click();
  await expect(page.locator('dv-npc-form')).toBeVisible();
  await expect(index(page)).toBeHidden();
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await expect(page.getByRole('button', { name: 'Gravar' })).toBeInViewport();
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

test('no mapa, cria um local, liga arrastando, desfaz, liga pelo teclado, grava e reabre', async ({
  page,
}) => {
  const map = page.locator('dv-world-map');
  const card = (name: string) => map.getByRole('button', { name: new RegExp(`^${name}`) });
  /** Puxa do ponto na borda de um cartão até o meio de outro. */
  const drag = async (from: string, to: string) => {
    await card(from).scrollIntoViewIfNeeded();
    const [start, end] = [await card(from).boundingBox(), await card(to).boundingBox()];
    if (start === null || end === null) {
      throw new Error('O cartão não está na tela.');
    }
    await page.mouse.move(start.x + start.width, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 8 });
    await page.mouse.up();
  };
  await page.goto('/#/c/nova/roteiro');
  await page.getByLabel('Título').fill(`Mapa ${Date.now()}`);
  await page.getByRole('button', { name: 'Mapa' }).click();
  // A campanha nova já tem um local, o começo; o que se cria fica sem caminho até ele.
  await map.getByRole('button', { name: 'Local', exact: true }).click();
  await expect(page.getByLabel('Nome', { exact: true })).toBeFocused();
  await page.keyboard.type('Moinho');
  await expect(card('Moinho')).toBeVisible();
  await expect(map.getByText('Sem caminho até aqui')).toBeVisible();

  await drag('Moinho', 'Início');
  await expect(card('Moinho')).toHaveAccessibleName(/Liga-se a Início/);
  await expect(map.getByText('Sem caminho até aqui')).toHaveCount(0);
  await page.getByRole('button', { name: 'Desfazer' }).click();
  await expect(card('Moinho')).not.toHaveAccessibleName(/Liga-se/);

  // O mesmo sem arrastar: o cartão abre a ficha, e o "+" dos caminhos liga.
  await card('Moinho').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Moinho' })).toBeVisible();
  await links(page).getByRole('button', { name: 'Ligar local' }).press('Enter');
  await page.keyboard.type('Início');
  await page.keyboard.press('Enter');
  await expect(card('Moinho')).toHaveAccessibleName(/Liga-se a Início/);

  await page.getByRole('button', { name: 'Criar campanha' }).click();
  await expect(page.getByText('Gravado', { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Mapa' }).click();
  await expect(card('Início')).toHaveAccessibleName(/Liga-se a Moinho/);
  await expect(page.getByText('Não gravado')).toHaveCount(0);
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
