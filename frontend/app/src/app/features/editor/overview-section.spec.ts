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
});
