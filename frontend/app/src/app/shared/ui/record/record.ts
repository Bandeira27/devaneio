import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { DvTooltip } from '../tooltip/tooltip';

/**
 * Uma linha de uma lista de registros (mesas, por exemplo): o nome, as anotações e as ações do registro. Vive dentro de
 * `<ul class="dv-records" role="list">` como `<dv-record name="...">`; o `role` devolve a semântica de lista que o CSS
 * sem marcador tira em alguns leitores de tela. O conteúdo vai em dois espaços:
 *
 * - `dvRecordMeta` (atributo em cada elemento): selos e notas da linha, que quebram com calma.
 * - `dvRecordActions` (atributo em cada botão ou link): as ações, em ordem fixa; a principal primeiro.
 *
 * O arranjo não depende do texto: abaixo de 40rem de largura do próprio quadro, o nome e as anotações ficam em cima e
 * as ações **sempre numa linha própria abaixo**; a partir daí, ao lado, alinhadas à direita. O nome é texto livre do
 * usuário: quebra em qualquer ponto e, passando de duas linhas, termina em reticências (o inteiro aparece num tooltip, só quando está cortado;
 * quem usa deve pôr o nome nos rótulos das ações). Até 3 ações cabem; mais que isso pede o menu de ações (rule 13).
 * Sem estados próprios: carregando, vazio e erro são da lista, não da linha. O foco e a saída da linha (animação, foco
 * devolvido depois de uma ação) ficam com quem usa; a linha em si não tem comportamento de teclado.
 */
@Component({
  selector: 'dv-record',
  imports: [DvTooltip],
  host: { role: 'listitem' },
  templateUrl: './record.html',
  styleUrl: './record.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DvRecord {
  /** O nome do registro, em destaque. */
  readonly name = input.required<string>();
}
