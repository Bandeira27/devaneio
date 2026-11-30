import type { Campaign, RulesView } from '@contract/api_responses';
import type { BlankOption } from '@shared/ui/blank/blank';

/**
 * As escolhas que as lacunas de uma regra oferecem, já em palavras: os lugares, NPCs, marcos, fatos, habilidades, itens
 * e recursos que a campanha e o sistema têm. Recurso que nem todos veem vem desabilitado com o motivo em `publicResources`
 * (gatilho, condição) e liberado em `resources` (alvo de efeito, que não expõe o valor).
 */
export interface RuleVocabulary {
  locations: BlankOption[];
  npcs: BlankOption[];
  beats: BlankOption[];
  facts: BlankOption[];
  skills: BlankOption[];
  items: BlankOption[];
  resources: BlankOption[];
  publicResources: BlankOption[];
  /** Os nomes que entram numa conta, para a dica do "quanto". */
  formulaNames: string;
}

const HIDDEN = 'Nem todos veem: aqui o valor se revelaria';

/** O vocabulário de uma campanha com o sistema dela (sem o sistema ainda, as listas dele vêm vazias). */
export function vocabulary(campaign: Campaign, rules: RulesView | null): RuleVocabulary {
  const resources = [...(rules?.resources ?? []), ...campaign.resources];
  const shortFact = (text: string): string =>
    text.length > 40 ? `${text.slice(0, 39).trimEnd()}…` : text;
  return {
    locations: campaign.locations.map((l) => ({ value: l.id, label: l.name || '(sem nome)' })),
    npcs: campaign.npcs.map((n) => ({ value: n.id, label: n.name || '(sem nome)' })),
    beats: campaign.beats.map((b) => ({ value: b.id, label: `«${b.title || 'sem título'}»` })),
    facts: campaign.facts.map((f) => ({
      value: f.id,
      label: `«${shortFact(f.text || 'sem texto')}»`,
    })),
    skills: (rules?.skills ?? []).map((s) => ({ value: s.id, label: s.name })),
    items: (rules?.weapons ?? []).map((w) => ({ value: w.id, label: w.name })),
    resources: resources.map((r) => ({ value: r.id, label: r.name || '(sem nome)' })),
    publicResources: resources.map((r) =>
      r.visible_to === 'all'
        ? { value: r.id, label: r.name || '(sem nome)' }
        : { value: r.id, label: r.name || '(sem nome)', disabled: true, hint: HIDDEN },
    ),
    formulaNames: [...(rules?.attributes ?? []), ...resources.filter((r) => r.visible_to === 'all')]
      .map((n) => `${n.id} (${n.name})`)
      .join(', '),
  };
}

/** Uma lista com uma escolha "qualquer" na frente (o filtro ausente do gatilho). */
export function withAny(label: string, options: readonly BlankOption[]): BlankOption[] {
  return [{ value: '', label }, ...options];
}
