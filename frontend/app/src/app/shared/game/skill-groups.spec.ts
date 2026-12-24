import { skillsByAttribute } from './skill-groups';

const attribute = (id: string, name: string) => ({
  id,
  name,
  description: '',
  min: 1,
  max: 5,
  default: 2,
  used_by: [],
});
const skill = (id: string, formula: string) => ({ id, name: id, description: '', formula });

describe('skillsByAttribute', () => {
  it('junta pelo atributo da fórmula, na ordem dos atributos, e o resto vai para Outras', () => {
    const groups = skillsByAttribute({
      attributes: [attribute('FOR', 'Força'), attribute('AGI', 'Agilidade')],
      skills: [
        skill('atirar', '2d6 + AGI'),
        skill('lutar', '2d6 + FOR'),
        skill('resistir', 'FOR * 2 + 1d6'),
        skill('acrobacia', '1d6 + FOR + AGI'),
        skill('sorte', '1d20'),
        skill('forja', '2d6 + FORJA'),
      ],
    });
    expect(groups.map((g) => [g.title, g.skills.map((s) => s.id)])).toEqual([
      ['Força', ['lutar', 'resistir']],
      ['Agilidade', ['atirar']],
      ['Outras', ['acrobacia', 'sorte', 'forja']],
    ]);
  });

  it('atributo sem habilidade não vira grupo vazio', () => {
    const groups = skillsByAttribute({
      attributes: [attribute('FOR', 'Força'), attribute('PRE', 'Presença')],
      skills: [skill('lutar', '2d6 + FOR')],
    });
    expect(groups.map((g) => g.title)).toEqual(['Força']);
  });
});
