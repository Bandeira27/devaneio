import type { Campaign } from '@contract/api_responses';
import { hostCampaign } from '../../testing/fixtures';
import { open } from './editor.testing';

async function openNpcs(campaign: Campaign = { ...hostCampaign, id: 'c' }) {
  const app = await open('/c/c/roteiro', { campaign });
  await app.click('a[href="/c/c/roteiro/npcs"]');
  await app.settle();
  const radios = (n: number): HTMLInputElement[] => {
    const choice = app.root().querySelectorAll('dv-choice')[n];
    return Array.from(choice?.querySelectorAll<HTMLInputElement>('input[type="radio"]') ?? []);
  };
  const saved = () => (app.validations.at(-1) as Campaign).npcs.map((n) => n.death_mark);
  return { ...app, radios, saved };
}

describe('Editor de campanhas: cena de morte do NPC', () => {
  it('cada NPC começa sem caveira, e a escolha é só dele', async () => {
    const { radios, settle, answer, saved } = await openNpcs();
    expect(radios(0).map((r) => r.checked)).toEqual([true, false]);
    radios(0)[1]?.click();
    await settle();
    await answer();
    expect(saved()).toEqual([true, false]);
    expect(radios(0).map((r) => r.checked)).toEqual([false, true]);
    expect(radios(1).map((r) => r.checked)).toEqual([true, false]);
  });

  it('voltar para "só o texto" desliga a marca', async () => {
    const { radios, settle, answer, saved } = await openNpcs();
    radios(0)[1]?.click();
    await settle();
    await answer();
    radios(0)[0]?.click();
    await settle();
    await answer();
    expect(saved()).toEqual([false, false]);
  });
});
