import type { Campaign } from '@contract/api_responses';
import { hostCampaign } from '../../testing/fixtures';
import { open } from './editor.testing';

async function openNpcs(campaign: Campaign = { ...hostCampaign, id: 'c' }) {
  const app = await open('/c/c/roteiro', { campaign });
  await app.click('a[href="/c/c/roteiro/npcs"]');
  /** Abre a ficha do NPC da posição `n`. */
  const show = (n: number) => app.click(`a[href="/c/c/roteiro/npcs/${n}"]`);
  await show(0);
  const radios = (): HTMLInputElement[] => {
    const choice = app.root().querySelector('dv-choice');
    return Array.from(choice?.querySelectorAll<HTMLInputElement>('input[type="radio"]') ?? []);
  };
  const saved = () => (app.validations.at(-1) as Campaign).npcs.map((n) => n.death_mark);
  return { ...app, radios, saved, show };
}

describe('Editor de campanhas: cena de morte do NPC', () => {
  it('cada NPC começa sem caveira, e a escolha é só dele', async () => {
    const { radios, settle, answer, saved, show } = await openNpcs();
    expect(radios().map((r) => r.checked)).toEqual([true, false]);
    radios()[1]?.click();
    await settle();
    await answer();
    expect(saved()).toEqual([true, false]);
    expect(radios().map((r) => r.checked)).toEqual([false, true]);
    await show(1);
    expect(radios().map((r) => r.checked)).toEqual([true, false]);
  });

  it('voltar para "só o texto" desliga a marca', async () => {
    const { radios, settle, answer, saved } = await openNpcs();
    radios()[1]?.click();
    await settle();
    await answer();
    radios()[0]?.click();
    await settle();
    await answer();
    expect(saved()).toEqual([false, false]);
  });
});
