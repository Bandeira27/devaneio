import { expect, test } from '@playwright/test';

test('no celular a folha do pé sai com a animação de saída, e não com a de entrada', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto('/#/c/sombra-do-vale/nova-mesa');
  await page.getByLabel('Seu nome').fill('Ana');
  await page.getByRole('button', { name: 'Criar mesa' }).click();
  await page.getByLabel('Nome do personagem').fill('Mira');
  await page.getByRole('button', { name: 'Salvar e ir para a sala' }).click();
  await page.getByRole('button', { name: 'Iniciar campanha' }).click();
  await page.getByRole('button', { name: 'Mostrar tudo' }).click();
  await page.getByRole('button', { name: 'Ir', exact: true }).click();
  const sheet = page.locator('.cdk-overlay-pane.dv-sheet');
  await expect(sheet).toHaveCSS('animation-name', 'dv-sheet-in');

  // Lê no mesmo instante do clique: a folha sai do documento quando a animação termina.
  const leaving = await page
    .getByRole('button', { name: /fechar/i })
    .evaluate((button: HTMLElement) => {
      button.click();
      const pane = button.closest('.cdk-overlay-pane');
      return pane === null ? '' : getComputedStyle(pane).animationName;
    });

  expect(leaving).toBe('dv-sheet-out');
  await expect(sheet).toHaveCount(0);
});

test('no celular a conversa é uma folha: abre sem focar o campo e o campo fica dentro dela', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 310 }); // a altura que sobra com o teclado aberto
  await page.goto('/#/c/sombra-do-vale/nova-mesa');
  await page.getByLabel('Seu nome').fill('Ana');
  await page.getByRole('button', { name: 'Criar mesa' }).click();
  await page.getByLabel('Nome do personagem').fill('Mira');
  await page.getByRole('button', { name: 'Salvar e ir para a sala' }).click();
  await page.getByRole('button', { name: 'Iniciar campanha' }).click();
  await page.getByRole('button', { name: /^Conversa/ }).click();

  const sheet = page.getByRole('dialog', { name: 'Conversa' });
  const field = sheet.getByRole('textbox', { name: 'Mensagem para o grupo' });
  await expect(sheet.getByRole('log')).toBeFocused();
  await field.fill('bora');
  await sheet.getByRole('button', { name: 'Enviar' }).click();
  await expect(sheet.getByRole('log')).toContainText('bora');
  await expect(field).toBeInViewport();

  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
});
