import type { SheetField } from '@contract/api_responses';
import type { ChoiceOption } from './choice-option';
import { SHEET_LIMITS } from './campaign-edit';

/** Os tipos de campo da ficha, em palavras, com o que cada um pede ao jogador. */
export const SHEET_KINDS: readonly (ChoiceOption & { value: SheetField['kind'] })[] = [
  {
    value: 'text',
    label: 'Texto curto',
    detail: `Uma linha, até ${SHEET_LIMITS.text} caracteres: alcunha, origem.`,
  },
  {
    value: 'note',
    label: 'Texto longo',
    detail: `Vários parágrafos, até ${SHEET_LIMITS.note} caracteres: história, aparência.`,
  },
  {
    value: 'choice',
    label: 'Escolha',
    detail: 'O jogador escolhe uma das opções que você escrever: classe, povo, antecedente.',
  },
];

/** Quem lê o valor de um campo da ficha, em palavras (a ordem é a do formulário). */
export const SHEET_VISIBILITY: readonly (ChoiceOption & { value: SheetField['visible_to'] })[] = [
  { value: 'all', label: 'Todos veem', detail: 'O grupo lê o valor na ficha do personagem.' },
  {
    value: 'owner',
    label: 'Só o jogador e você',
    detail: 'Cada jogador lê o do seu personagem; os outros jogadores não.',
  },
  { value: 'host', label: 'Só você', detail: 'Anotação do anfitrião sobre o personagem.' },
];

/** O maior tamanho que um campo de texto aceita (o dele, ou o teto do tipo); `null` numa escolha. */
export function textLimit(field: Pick<SheetField, 'kind' | 'max_length'>): number | null {
  return field.kind === 'choice' ? null : (field.max_length ?? SHEET_LIMITS[field.kind]);
}

/** Uma lista em português: "a", "a e b", "a, b e c". */
export function commaList(items: readonly string[]): string {
  if (items.length <= 1) {
    return items.join('');
  }
  return `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`;
}
