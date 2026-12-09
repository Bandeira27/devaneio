import type { Campaign } from '@contract/api_responses';
import { hostCampaign } from '../../testing/fixtures';
import { open } from './editor.testing';

const campaign: Campaign = { ...hostCampaign, id: 'c' };

describe('Editor de campanhas: visão geral', () => {
  it('a animação do dado vem ligada e o autor pode desligá-la', async () => {
    const { root, click, answer, validations } = await open('/c/c/roteiro', { campaign });
    const section = () => root().querySelector('dv-overview-section') as HTMLElement;
    const radio = (value: string) =>
      section().querySelector<HTMLInputElement>(`input[type="radio"][value="${value}"]`);
    expect(section().textContent).toContain('Animação do dado');
    expect(radio('on')?.checked).toBe(true);

    await click('dv-overview-section input[type="radio"][value="off"]');
    await answer();
    expect((validations.at(-1) as Campaign).dice_animation).toBe(false);
    expect(radio('off')?.checked).toBe(true);
  });

  it('o autor escolhe as habilidades que o jogador pode testar (nenhuma marcada vale todas)', async () => {
    const { root, click, answer, validations } = await open('/c/c/roteiro', { campaign });
    const section = () => root().querySelector('dv-overview-section') as HTMLElement;
    const box = (label: string) =>
      Array.from(section().querySelectorAll<HTMLLabelElement>('dv-check-list label'))
        .find((l) => l.textContent?.trim() === label)
        ?.querySelector('input') as HTMLInputElement;
    expect(section().textContent).toContain('Habilidades de teste');
    expect(section().textContent).toContain('Nenhuma marcada: o jogador pode testar todas');
    expect(box('Lutar').checked).toBe(false);

    box('Lutar').click();
    await answer();
    expect((validations.at(-1) as Campaign).test_skills).toEqual(['lutar']);
    expect(box('Lutar').checked).toBe(true);

    box('Lutar').click();
    await answer();
    expect((validations.at(-1) as Campaign).test_skills).toEqual([]);
  });
});
