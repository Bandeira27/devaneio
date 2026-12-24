import type { Campaign } from '@contract/api_responses';
import { hostCampaign } from '../../testing/fixtures';
import { open } from './editor.testing';

const campaign: Campaign = { ...hostCampaign, id: 'c' };

describe('Editor de campanhas: visão geral', () => {
  it('a animação do dado vem ligada e o autor pode desligá-la', async () => {
    const { root, click, answer, validations } = await open('/c/c/roteiro', { campaign });
    const section = () => root().querySelector('dv-campaign-form') as HTMLElement;
    const radio = (value: string) =>
      section().querySelector<HTMLInputElement>(`input[type="radio"][value="${value}"]`);
    expect(section().textContent).toContain('Animação do dado');
    expect(radio('on')?.checked).toBe(true);

    await click('dv-campaign-form input[type="radio"][value="off"]');
    await answer();
    expect((validations.at(-1) as Campaign).dice_animation).toBe(false);
    expect(radio('off')?.checked).toBe(true);
  });

  describe('habilidades de teste', () => {
    async function skills(test_skills: string[] = []) {
      const { root, answer, validations } = await open('/c/c/roteiro', {
        campaign: { ...campaign, test_skills },
      });
      const pick = () => root().querySelector('dv-skill-pick') as HTMLElement;
      const labelled = (label: string) =>
        Array.from(pick().querySelectorAll('label'))
          .find((l) => l.textContent?.trim().startsWith(label))
          ?.querySelector('input') as HTMLInputElement;
      const press = async (label: string) => {
        labelled(label).click();
        await answer();
      };
      const saved = () => (validations.at(-1) as Campaign).test_skills;
      return { pick, labelled, press, saved };
    }

    it('valem todas até o autor escolher; escolhendo sem nenhuma marcada, a tela diz que ainda são todas', async () => {
      const { pick, labelled, press, saved } = await skills();
      expect(labelled('Todas as do sistema').checked).toBe(true);
      expect(labelled('Lutar')).toBeUndefined();

      labelled('Só as que eu escolher').click();
      await vi.waitFor(() => expect(labelled('Lutar')).toBeDefined());
      expect(pick().textContent).toContain('Marque ao menos uma');

      await press('Lutar');
      expect(saved()).toEqual(['lutar']);
      expect(labelled('Lutar').checked).toBe(true);
      expect(pick().textContent).toContain('1 de ');

      await press('Lutar');
      expect(saved()).toEqual([]);
      expect(labelled('Só as que eu escolher').checked).toBe(true); // continua escolhendo
    });

    it('voltar a "todas" limpa a lista, e mudar de ideia traz as marcadas de volta', async () => {
      const { labelled, press, saved } = await skills(['lutar']);
      expect(labelled('Lutar').checked).toBe(true);
      await press('Todas as do sistema');
      expect(saved()).toEqual([]);
      await press('Só as que eu escolher');
      expect(saved()).toEqual(['lutar']);
    });

    it('uma marcada que o sistema não tem mais aparece à parte, para poder sair', async () => {
      const { pick, press, saved } = await skills(['lutar', 'magia-antiga']);
      expect(pick().textContent).toContain('O sistema não tem mais');
      await press('magia-antiga');
      expect(saved()).toEqual(['lutar']);
    });
  });
});
