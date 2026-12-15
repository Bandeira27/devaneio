import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { Meta, StoryObj } from '@storybook/angular-vite';
import { story } from '../../../testing/story';
import { CELULAR, DESKTOP } from '../../../testing/screen';
import { DvBadge } from '../../../shared/ui/badge/badge';
import { DvBlank } from '../../../shared/ui/blank/blank';
import { DvBlankField } from '../../../shared/ui/blank/blank-field';
import { DvButton } from '../../../shared/ui/button/button';
import { DvChoice } from '../../../shared/ui/choice/choice';
import { DvField } from '../../../shared/ui/field/field';
import { DvInput } from '../../../shared/ui/field/input';
import { DvIcon } from '../../../shared/ui/icon/icon';
import { DvNotice } from '../../../shared/ui/notice/notice';
import { DvRecord } from '../../../shared/ui/record/record';

/**
 * Protótipo das ações próprias do autor no editor (#53, desenho em docs/desenho-acoes.md). A tela ainda não existe: a
 * story monta a seção "Ações" com os componentes de hoje, no padrão da seção "Regras" (frase com lacunas), e dados falsos.
 */
type Stage = 'empty' | 'list' | 'built' | 'move' | 'errors';

const SKILLS = [
  { value: 'saber', label: 'Saber' },
  { value: 'persuadir', label: 'Persuadir' },
  { value: 'intimidar', label: 'Intimidar' },
];
const LEVELS = [
  { value: 'facil', label: 'fácil' },
  { value: 'normal', label: 'normal' },
  { value: 'dificil', label: 'difícil' },
];
const WHO = [
  { value: 'param', label: 'o alvo escolhido' },
  { value: 'actor', label: 'quem usa' },
  { value: 'each', label: 'cada personagem' },
];
const RESOURCES = [
  { value: 'MANA', label: 'Mana' },
  { value: 'ESTRESSE', label: 'Estresse' },
];
const STEP_KINDS = [
  { value: 'check', label: 'testar uma habilidade' },
  { value: 'damage', label: 'causar dano' },
  { value: 'heal', label: 'curar' },
  { value: 'resource', label: 'mudar um recurso' },
  { value: 'move', label: 'mover o grupo' },
  { value: 'beat', label: 'mexer num marco' },
];
const PLACES = [
  { value: 'floresta', label: 'Floresta Cinzenta' },
  { value: 'ruinas', label: 'Ruínas do Templo' },
];

/** A seção "Ações" do editor, no estado pedido. */
@Component({
  selector: 'dv-demo-actions-section',
  imports: [
    DvBadge,
    DvBlank,
    DvBlankField,
    DvButton,
    DvChoice,
    DvField,
    DvInput,
    DvIcon,
    DvNotice,
    DvRecord,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="dv-card dv-stack" aria-labelledby="acoes-titulo">
      @if (stage() === 'empty' || stage() === 'list') {
        <h2 id="acoes-titulo" class="dv-section">Ações</h2>
        <p class="dv-note">
          Uma ação é um verbo seu, como “lançar feitiço” ou “intimidar”: os jogadores a usam na
          mesa, e você a monta com o que o jogo já sabe fazer.
        </p>
        @if (stage() === 'empty') {
          <div class="empty">
            <p class="dv-lede">Este sistema ainda não tem ações próprias.</p>
            <p class="dv-note">
              Comece por uma simples: um teste de habilidade e o que acontece se passar ou falhar.
            </p>
            <button dvButton="primary" type="button">
              <dv-icon name="add" size="sm" />Criar ação
            </button>
          </div>
        } @else {
          <ul class="dv-records" role="list">
            <dv-record name="Lançar feitiço">
              <dv-badge dvRecordMeta tone="info">ação principal</dv-badge>
              <dv-badge dvRecordMeta tone="ok">o mestre de IA pode propor</dv-badge>
              <span dvRecordMeta class="dv-note">
                Testa Saber (normal); se passar, causa 2d6 de dano ao alvo; se falhar, perde 1 de
                Mana.
              </span>
              <a dvRecordActions dvButton dvSize="sm" href="#">Editar</a>
            </dv-record>
            <dv-record name="Intimidar">
              <dv-badge dvRecordMeta tone="info">ação principal</dv-badge>
              <span dvRecordMeta class="dv-note">
                Testa Intimidar (normal) contra o alvo; se passar, o humor dele cai 1.
              </span>
              <a dvRecordActions dvButton dvSize="sm" href="#">Editar</a>
            </dv-record>
            <dv-record name="Sentir a sombra">
              <dv-badge dvRecordMeta tone="neutral">leitura</dv-badge>
              <span dvRecordMeta class="dv-note">Mostra o Estresse e a Corrupção do grupo.</span>
              <a dvRecordActions dvButton dvSize="sm" href="#">Editar</a>
            </dv-record>
            <dv-record name="Punir o grupo">
              <dv-badge dvRecordMeta tone="warn">do anfitrião</dv-badge>
              <span dvRecordMeta class="dv-note">Cada personagem sofre 1d4 de dano.</span>
              <a dvRecordActions dvButton dvSize="sm" href="#">Editar</a>
            </dv-record>
          </ul>
          <button dvButton type="button"><dv-icon name="add" size="sm" />Criar ação</button>
        }
      } @else {
        <a class="dv-back" href="#"><dv-icon name="back" size="sm" />Ações</a>
        <h2 id="acoes-titulo" class="dv-section">Ação: Lançar feitiço</h2>
        <p class="dv-note">
          Toque nas partes sublinhadas para escolher. Só aparece o que vale naquele lugar.
        </p>

        @if (stage() === 'errors') {
          <dv-notice kind="error">
            <p class="problems-title">Antes de gravar, resolva:</p>
            <ul class="problems">
              <li>
                Uma ação do anfitrião não pode ser proposta pelo mestre de IA: desmarque uma das
                duas.
              </li>
              <li>
                O passo 2 age no “alvo escolhido”, mas a ação não pede alvo: escolha quem é o alvo.
              </li>
              <li>
                O passo 3 muda Segredo, que só o anfitrião vê: jogador não pode usar esta ação.
              </li>
            </ul>
          </dv-notice>
        }

        <dv-field label="Nome (como aparece para os jogadores)">
          <input dvInput type="text" value="Lançar feitiço" />
        </dv-field>
        <dv-field label="Para que serve" hint="Opcional.">
          <textarea dvInput rows="2">Um feitiço de dano que gasta Mana.</textarea>
        </dv-field>

        <dv-choice
          legend="Quem pode usar"
          [value]="stage() === 'errors' ? 'host' : 'action'"
          [options]="[
            {
              value: 'action',
              label: 'Jogadores, gastando a ação do turno',
              detail: 'Como atacar ou testar',
            },
            {
              value: 'read',
              label: 'Jogadores, só para consultar',
              detail: 'Não gasta a ação nem muda a partida',
            },
            { value: 'host', label: 'Só o anfitrião', detail: 'Fica no painel dele' },
          ]"
        />
        <label class="check">
          <input type="checkbox" [checked]="true" />
          O mestre de IA pode propor esta ação
        </label>

        <div class="sentence dv-lede">
          <section class="part" aria-labelledby="alvo">
            <h3 id="alvo" class="part__key dv-note">Alvo</h3>
            <div class="part__lines">
              <p class="line">
                Quem usa escolhe
                <dv-blank
                  label="Alvo"
                  [options]="[
                    { value: 'none', label: 'ninguém' },
                    { value: 'npc', label: 'um NPC do local' },
                    { value: 'character', label: 'um personagem' },
                    { value: 'place', label: 'um local ligado' },
                  ]"
                  [value]="stage() === 'errors' ? 'none' : 'npc'"
                />.
              </p>
            </div>
          </section>

          <section class="part" aria-labelledby="passos" data-part="steps">
            <h3 id="passos" class="part__key dv-note">Passos</h3>
            <div class="part__lines">
              @if (stage() === 'move') {
                <div class="row">
                  <p class="line">
                    Passo 1: o grupo vai para
                    <dv-blank label="Local" [options]="places" value="floresta" />
                  </p>
                  <button dvButton dvSize="sm" type="button" aria-label="Tirar o passo 1">
                    <dv-icon name="close" size="sm" />
                  </button>
                </div>
                <p class="dv-note">
                  Só locais ligados ao local atual: é o mesmo que o comando “ir”.
                </p>
              } @else {
                <div class="row">
                  <p class="line">
                    Passo 1: testa
                    <dv-blank label="Habilidade" [options]="skills" value="saber" />
                    <dv-blank label="Dificuldade" [options]="levels" value="normal" />
                  </p>
                  <button dvButton dvSize="sm" type="button" aria-label="Tirar o passo 1">
                    <dv-icon name="close" size="sm" />
                  </button>
                </div>
                <div class="branch">
                  <h4 class="branch__key dv-note">Se passar</h4>
                  <div class="row">
                    <p class="line">
                      <dv-blank
                        label="Quem"
                        [options]="who"
                        [value]="stage() === 'errors' ? 'param' : 'param'"
                        [invalid]="stage() === 'errors' ? 'a ação não pede alvo' : ''"
                      />
                      sofre
                      <dv-blank-field label="Quanto" [wide]="true" value="2d6" />
                      de dano
                    </p>
                    <button dvButton dvSize="sm" type="button" aria-label="Tirar o passo 2">
                      <dv-icon name="close" size="sm" />
                    </button>
                  </div>
                  <span class="add">
                    <dv-blank
                      label="Acrescentar passo se passar"
                      placeholder="passo"
                      [action]="true"
                      [options]="stepKinds"
                    />
                  </span>
                </div>
                <div class="branch">
                  <h4 class="branch__key dv-note">Se falhar</h4>
                  <div class="row">
                    <p class="line">
                      <dv-blank label="Quem" [options]="who" value="actor" />
                      perde
                      <dv-blank-field label="Quanto" [wide]="true" value="1" />
                      de
                      <dv-blank
                        label="Recurso"
                        [options]="resources"
                        [value]="stage() === 'errors' ? 'SEGREDO' : 'MANA'"
                        [invalid]="stage() === 'errors' ? 'só o anfitrião vê Segredo' : ''"
                      />
                    </p>
                    <button dvButton dvSize="sm" type="button" aria-label="Tirar o passo 3">
                      <dv-icon name="close" size="sm" />
                    </button>
                  </div>
                  <span class="add">
                    <dv-blank
                      label="Acrescentar passo se falhar"
                      placeholder="passo"
                      [action]="true"
                      [options]="stepKinds"
                    />
                  </span>
                </div>
              }
              <p class="dv-note">
                Até 16 passos por ação. Usados: {{ stage() === 'move' ? 1 : 3 }}.
              </p>
              <span class="add">
                <dv-blank
                  label="Acrescentar passo"
                  placeholder="passo"
                  [action]="true"
                  [options]="stepKinds"
                />
              </span>
            </div>
          </section>
        </div>

        <div class="reads" aria-live="polite">
          <h3 class="dv-note">Como o jogo lê</h3>
          @if (stage() === 'move') {
            <p class="dv-lede">Lançar feitiço: o grupo vai para a Floresta Cinzenta.</p>
          } @else {
            <p class="dv-lede">
              Lançar feitiço: testa Saber (normal); se passar, o alvo sofre 2d6 de dano; se falhar,
              quem usa perde 1 de Mana.
            </p>
          }
        </div>

        <div class="foot">
          <a dvButton href="#">Voltar às ações</a>
          <button dvButton="danger" dvSize="sm" type="button">
            <dv-icon name="trash" size="sm" />Remover ação
          </button>
        </div>
      }
    </section>
  `,
  styles: `
    .empty {
      display: grid;
      gap: var(--dv-space-2);
      justify-items: start;
    }
    .empty p {
      margin: 0;
    }
    .check {
      display: flex;
      align-items: center;
      gap: var(--dv-space-2);
      min-height: var(--dv-touch);
    }
    .sentence {
      display: grid;
      gap: var(--dv-space-3);
    }
    .part {
      display: grid;
      grid-template-columns: 5rem minmax(0, 1fr);
      gap: var(--dv-space-2);
      padding-top: var(--dv-space-3);
      border-top: var(--dv-border-width) solid var(--dv-line);
    }
    .part__key,
    .branch__key {
      margin: 0;
      padding-top: var(--dv-space-1);
    }
    .part__lines {
      display: grid;
      gap: var(--dv-space-2);
      justify-items: start;
    }
    .line {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      column-gap: var(--dv-space-1);
      margin: 0;
    }
    .row {
      display: grid;
      grid-template-columns: minmax(0, max-content) auto;
      align-items: start;
      gap: var(--dv-space-2);
    }
    .branch {
      display: grid;
      gap: var(--dv-space-2);
      justify-items: start;
      margin-inline-start: var(--dv-space-4);
      padding-inline-start: var(--dv-space-3);
      border-inline-start: var(--dv-border-width) solid var(--dv-line);
    }
    .reads {
      display: grid;
      gap: var(--dv-space-2);
    }
    .reads h3,
    .reads p {
      margin: 0;
    }
    .foot {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: var(--dv-space-2);
    }
    .problems-title {
      margin: 0;
    }
    .problems {
      margin: var(--dv-space-1) 0 0;
      padding-inline-start: var(--dv-space-4);
    }
    @media (max-width: 40rem) {
      .part {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
class DemoActionsSection {
  readonly stage = input<Stage>('list');
  protected readonly skills = SKILLS;
  protected readonly levels = LEVELS;
  protected readonly who = WHO;
  protected readonly resources = RESOURCES;
  protected readonly stepKinds = STEP_KINDS;
  protected readonly places = PLACES;
}

const meta: Meta = { title: 'Telas/Editor/Ações' };
export default meta;

function screen(stage: Stage, globals: typeof DESKTOP | typeof CELULAR): StoryObj {
  return {
    ...story([DemoActionsSection], `<dv-demo-actions-section stage="${stage}" />`),
    globals,
  };
}

/** Sem ações: o vazio explica o que é uma ação e leva a criar a primeira. */
export const Vazio: StoryObj = screen('empty', DESKTOP);
export const VazioCelular: StoryObj = screen('empty', CELULAR);

/** As ações do sistema: papel, se o mestre de IA pode propor, e a frase do que cada uma faz. */
export const Lista: StoryObj = screen('list', DESKTOP);
export const ListaCelular: StoryObj = screen('list', CELULAR);

/** Uma ação montada: papel, alvo, um teste com os passos do "se passar" e do "se falhar", e como o jogo a lê. */
export const AcaoMontada: StoryObj = screen('built', DESKTOP);
export const AcaoMontadaCelular: StoryObj = screen('built', CELULAR);

/** O passo de mover: só locais ligados ao atual, como o comando "ir". */
export const PassoDeMover: StoryObj = screen('move', DESKTOP);
export const PassoDeMoverCelular: StoryObj = screen('move', CELULAR);

/** Os erros de autoria, em português, antes de gravar: o aviso no topo e a lacuna marcada em cada passo. */
export const ErrosDeAutoria: StoryObj = screen('errors', DESKTOP);
export const ErrosDeAutoriaCelular: StoryObj = screen('errors', CELULAR);
