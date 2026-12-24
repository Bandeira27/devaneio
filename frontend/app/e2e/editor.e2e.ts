import { expect, test, type Page } from '@playwright/test';

/** O editor com o servidor de verdade: montar uma cena inteira sem sair do Mundo, gravar e reabrir. */

const index = (page: Page) => page.getByRole('navigation', { name: 'Índice da campanha' });
const links = (page: Page) => page.getByRole('complementary', { name: 'Ligações do item' });

/** Cria um item ligado ao que está aberto, pelo grupo de ligações. */
async function createLinked(page: Page, one: string, name: string): Promise<void> {
  await links(page)
    .getByRole('button', { name: `Criar ${one}` })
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
  await page.getByRole('button', { name: 'Acrescentar condição' }).first().click();
  await page.getByRole('menuitem', { name: 'O grupo estiver num lugar' }).click();
  await page.getByRole('button', { name: /^Lugar:/ }).click();
  await page.getByRole('menuitemradio', { name: 'Moinho' }).click();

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
