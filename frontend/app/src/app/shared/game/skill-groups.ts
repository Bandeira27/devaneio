import type { RulesView, SkillInfo } from '@contract/api_responses';

/** As habilidades de um atributo, com o nome dele. */
export interface SkillGroup {
  title: string;
  skills: SkillInfo[];
}

/**
 * As habilidades do sistema agrupadas pelo atributo da fórmula (`2d6 + FOR` é de Força), na ordem dos atributos. A que
 * não usa nenhum, ou usa mais de um, vai para "Outras", no fim. Grupo vazio não vem.
 */
export function skillsByAttribute(rules: Pick<RulesView, 'attributes' | 'skills'>): SkillGroup[] {
  const ownerOf = (skill: SkillInfo): string | null => {
    const names = new Set(skill.formula.match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? []);
    const used = rules.attributes.filter((a) => names.has(a.id));
    return used.length === 1 ? (used[0]?.id ?? null) : null;
  };
  return [
    ...rules.attributes.map((a) => ({
      title: a.name,
      skills: rules.skills.filter((s) => ownerOf(s) === a.id),
    })),
    { title: 'Outras', skills: rules.skills.filter((s) => ownerOf(s) === null) },
  ].filter((group) => group.skills.length > 0);
}
