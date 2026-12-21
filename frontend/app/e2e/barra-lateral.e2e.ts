import { expect, test } from '@playwright/test';

test('no computador a barra recolhe, lembra a escolha e leva às campanhas', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/#/c/sombra-do-vale/mesas');
  const nav = page.getByRole('navigation', { name: 'Navegação principal' });
  await expect(nav.getByRole('link', { name: 'Mesas' })).toHaveAttribute('aria-current', 'page');

  await page.getByRole('button', { name: 'Recolher a barra lateral' }).click();
  const toggle = page.getByRole('button', { name: 'Abrir a barra lateral' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(nav.getByRole('link', { name: 'Mesas' })).toHaveCount(0); // recolhida: sem as partes da campanha

  await page.reload();
  await expect(page.getByRole('button', { name: 'Abrir a barra lateral' })).toBeVisible(); // a escolha ficou

  await page.keyboard.press('Control+b');
  await expect(page.getByRole('button', { name: 'Recolher a barra lateral' })).toBeVisible();
  await nav.getByRole('link', { name: 'Campanhas' }).click();
  await expect(page.getByRole('heading', { name: 'Suas campanhas' })).toBeVisible();
});

test('no celular o botão abre a gaveta já no primeiro toque, e escolher um destino a fecha', async ({
  page,
}) => {
  await page.setViewportSize({ width: 400, height: 800 });
  await page.goto('/#/');
  await page.getByRole('button', { name: 'Abrir a barra lateral' }).click(); // o primeiro toque, sem esperar nada
  const drawer = page.getByRole('dialog', { name: 'Navegação principal' });
  await expect(drawer).toBeVisible();
  await drawer.getByRole('link', { name: 'A Sombra do Vale' }).click();
  await expect(drawer).toHaveCount(0);
  await expect(page).toHaveURL(/#\/c\/sombra-do-vale$/);
});

test('o painel do anfitrião flutua sobre a mesa sem mexer nela, e Esc o fecha', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.goto('/#/c/sombra-do-vale/nova-mesa');
  await page.getByLabel('Seu nome').fill('Ana');
  await page.getByRole('button', { name: 'Criar mesa' }).click();
  await page.getByLabel('Nome do personagem').fill('Mira');
  await page.getByRole('button', { name: 'Salvar e ir para a sala' }).click();
  await page.getByRole('button', { name: 'Iniciar campanha' }).click();
  const story = page.getByRole('region', { name: 'A história' });
  await expect(story).toContainText('A partida começou.');

  // Mede só com a história completa: o último trecho (o marco da chegada) vem logo depois do começo da partida.
  await expect(story).toContainText('Marco ativado: Chegada à vila.');
  await expect(page.getByRole('heading', { name: 'Vila de Pedra Alta' })).toBeVisible({
    timeout: 20_000,
  });
  const before = await story.boundingBox();
  await page.getByRole('button', { name: 'Anfitrião' }).click();
  const panel = page.getByRole('complementary', { name: 'Painel do anfitrião' });
  await expect(panel).toBeVisible();
  expect(await story.boundingBox()).toEqual(before); // a mesa não se mexeu: o painel só a cobre
  await expect(story).toBeVisible(); // e a cena segue à vista

  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Anfitrião' })).toBeFocused();
});

test('o painel do anfitrião não fica sob o cabeçalho: o título e o × aparecem e fecham o painel', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.goto('/#/c/sombra-do-vale/nova-mesa');
  await page.getByLabel('Seu nome').fill('Ana');
  await page.getByRole('button', { name: 'Criar mesa' }).click();
  await page.getByLabel('Nome do personagem').fill('Mira');
  await page.getByRole('button', { name: 'Salvar e ir para a sala' }).click();
  await page.getByRole('button', { name: 'Iniciar campanha' }).click();
  await expect(page.getByRole('region', { name: 'A história' })).toContainText(
    'A partida começou.',
  );

  await page.getByRole('button', { name: 'Anfitrião' }).click();
  const panel = page.getByRole('complementary', { name: 'Painel do anfitrião' });
  const close = panel.getByRole('button', { name: 'Fechar o painel' });
  // O clique só acontece se nada cobre o botão: com o cabeçalho do app por cima, o teste esperaria até falhar.
  await close.click({ timeout: 5_000 });
  await expect(panel).toHaveCount(0);

  // E o cabeçalho do app é o que está no topo, acima do painel.
  await page.getByRole('button', { name: 'Anfitrião' }).click();
  const head = await panel.getByRole('heading', { name: 'Painel do anfitrião' }).boundingBox();
  const bar = await page.locator('.shell__bar').boundingBox();
  expect(head?.y ?? 0).toBeGreaterThanOrEqual((bar?.y ?? 0) + (bar?.height ?? 0));
});
