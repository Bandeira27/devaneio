import type { Meta, StoryObj } from '@storybook/angular-vite';
import { story } from '../../../testing/story';
import { DvBadge } from '../badge/badge';
import { DvButton } from '../button/button';
import { DvRecord } from './record';

const meta: Meta = { title: 'Componentes/Dados do jogo/Registro' };
export default meta;

export const UmaAcao: StoryObj = story(
  [DvRecord, DvBadge, DvButton],
  `<ul class="dv-records" role="list">
    <dv-record name="Mesa de Ana">
      <dv-badge dvRecordMeta tone="ok">em jogo</dv-badge>
      <span dvRecordMeta class="dv-note">2 jogadores · ontem</span>
      <button dvRecordActions dvButton="primary" type="button">Continuar</button>
    </dv-record>
  </ul>`,
);

export const TresAcoesENomeLongo: StoryObj = story(
  [DvRecord, DvBadge, DvButton],
  `<ul class="dv-records" role="list">
    <dv-record name="Mesa de uma pessoa com um nome muito, muito comprido que passa de duas linhas no celular e termina em reticências quando não cabe no espaço da linha">
      <dv-badge dvRecordMeta tone="info">anfitrião</dv-badge>
      <span dvRecordMeta class="dv-note">hoje</span>
      <button dvRecordActions dvButton="primary" type="button">Abrir</button>
      <button dvRecordActions dvButton dvSize="sm" type="button">Esquecer neste navegador</button>
      <button dvRecordActions dvButton dvSize="sm" type="button">Arquivar</button>
    </dv-record>
    <dv-record name="Mesa de Ana">
      <span dvRecordMeta class="dv-note">2 jogadores · 14 de nov., 21:05</span>
      <button dvRecordActions dvButton dvSize="sm" type="button">Arquivar</button>
    </dv-record>
  </ul>`,
);
