import type { Meta, StoryObj } from '@storybook/angular-vite';
import { CELULAR, DESKTOP, pressing, screen } from '../../../testing/screen';
import { editorServer } from '../../../testing/demo-editor';

const meta: Meta = { title: 'Telas/Editor/Seções' };
export default meta;

const server = editorServer();
const BASE = '/c/sombra-do-vale/roteiro';
const BLANK = '/c/nova/roteiro';

/** A visão geral: título, premissa, sistema de regras e local de início. */
export const VisaoGeral: StoryObj = screen(server, { url: `${BASE}` }, '#geral-titulo', DESKTOP);
export const VisaoGeralCelular: StoryObj = screen(
  server,
  { url: `${BASE}` },
  '#geral-titulo',
  CELULAR,
);

/** Os lugares e as conexões entre eles, com as notas privadas. */
export const Locais: StoryObj = screen(
  server,
  { url: `${BASE}/locais` },
  '#locais-titulo',
  DESKTOP,
);
export const LocaisCelular: StoryObj = screen(
  server,
  { url: `${BASE}/locais` },
  '#locais-titulo',
  CELULAR,
);

/** A mesma seção numa campanha nova, ainda sem nada: o que aparece quando a lista está vazia. */
export const LocaisVazio: StoryObj = screen(
  server,
  { url: `${BLANK}/locais` },
  '#locais-titulo',
  DESKTOP,
);
export const LocaisVazioCelular: StoryObj = screen(
  server,
  { url: `${BLANK}/locais` },
  '#locais-titulo',
  CELULAR,
);

/** Os NPCs, onde estão, a facção e a disposição. */
export const Npcs: StoryObj = screen(server, { url: `${BASE}/npcs` }, '#npcs-titulo', DESKTOP);
export const NpcsCelular: StoryObj = screen(
  server,
  { url: `${BASE}/npcs` },
  '#npcs-titulo',
  CELULAR,
);

/** A mesma seção numa campanha nova, ainda sem nada: o que aparece quando a lista está vazia. */
export const NpcsVazio: StoryObj = screen(
  server,
  { url: `${BLANK}/npcs` },
  '#npcs-titulo',
  DESKTOP,
);
export const NpcsVazioCelular: StoryObj = screen(
  server,
  { url: `${BLANK}/npcs` },
  '#npcs-titulo',
  CELULAR,
);

/** As facções, os objetivos e as notas privadas. */
export const Faccoes: StoryObj = screen(
  server,
  { url: `${BASE}/faccoes` },
  '#faccoes-titulo',
  DESKTOP,
);
export const FaccoesCelular: StoryObj = screen(
  server,
  { url: `${BASE}/faccoes` },
  '#faccoes-titulo',
  CELULAR,
);

/** A mesma seção numa campanha nova, ainda sem nada: o que aparece quando a lista está vazia. */
export const FaccoesVazio: StoryObj = screen(
  server,
  { url: `${BLANK}/faccoes` },
  '#faccoes-titulo',
  DESKTOP,
);
export const FaccoesVazioCelular: StoryObj = screen(
  server,
  { url: `${BLANK}/faccoes` },
  '#faccoes-titulo',
  CELULAR,
);

/** Os marcos da história e as condições de ativar e de cumprir. */
export const Marcos: StoryObj = screen(
  server,
  { url: `${BASE}/marcos` },
  '#marcos-titulo',
  DESKTOP,
);
export const MarcosCelular: StoryObj = screen(
  server,
  { url: `${BASE}/marcos` },
  '#marcos-titulo',
  CELULAR,
);

/** A mesma seção numa campanha nova, ainda sem nada: o que aparece quando a lista está vazia. */
export const MarcosVazio: StoryObj = screen(
  server,
  { url: `${BLANK}/marcos` },
  '#marcos-titulo',
  DESKTOP,
);
export const MarcosVazioCelular: StoryObj = screen(
  server,
  { url: `${BLANK}/marcos` },
  '#marcos-titulo',
  CELULAR,
);

/** Os fatos que o grupo descobre e o que revela cada um. */
export const Fatos: StoryObj = screen(server, { url: `${BASE}/fatos` }, '#fatos-titulo', DESKTOP);
export const FatosCelular: StoryObj = screen(
  server,
  { url: `${BASE}/fatos` },
  '#fatos-titulo',
  CELULAR,
);

/** A mesma seção numa campanha nova, ainda sem nada: o que aparece quando a lista está vazia. */
export const FatosVazio: StoryObj = screen(
  server,
  { url: `${BLANK}/fatos` },
  '#fatos-titulo',
  DESKTOP,
);
export const FatosVazioCelular: StoryObj = screen(
  server,
  { url: `${BLANK}/fatos` },
  '#fatos-titulo',
  CELULAR,
);

/** As entradas da crônica que o Livro mostra ao grupo. */
export const Cronica: StoryObj = screen(
  server,
  { url: `${BASE}/cronica` },
  '#cronica-titulo',
  DESKTOP,
);
export const CronicaCelular: StoryObj = screen(
  server,
  { url: `${BASE}/cronica` },
  '#cronica-titulo',
  CELULAR,
);

/** A mesma seção numa campanha nova, ainda sem nada: o que aparece quando a lista está vazia. */
export const CronicaVazio: StoryObj = screen(
  server,
  { url: `${BLANK}/cronica` },
  '#cronica-titulo',
  DESKTOP,
);
export const CronicaVazioCelular: StoryObj = screen(
  server,
  { url: `${BLANK}/cronica` },
  '#cronica-titulo',
  CELULAR,
);

/** O primeiro local aberto: nome, descrição, conexões e as notas privadas. */
export const LocalAberto: StoryObj = screen(
  server,
  { url: `${BASE}/locais` },
  '#locais-titulo',
  DESKTOP,
  pressing('.list dv-disclosure summary'),
);
export const LocalAbertoCelular: StoryObj = screen(
  server,
  { url: `${BASE}/locais` },
  '#locais-titulo',
  CELULAR,
  pressing('.list dv-disclosure summary'),
);

/** O primeiro NPC aberto: onde está, a facção, a disposição e as notas privadas. */
export const NpcAberto: StoryObj = screen(
  server,
  { url: `${BASE}/npcs` },
  '#npcs-titulo',
  DESKTOP,
  pressing('.list dv-disclosure summary'),
);
export const NpcAbertoCelular: StoryObj = screen(
  server,
  { url: `${BASE}/npcs` },
  '#npcs-titulo',
  CELULAR,
  pressing('.list dv-disclosure summary'),
);

/** O primeiro marco aberto: a descrição e as condições de ativar e de cumprir. */
export const MarcoAberto: StoryObj = screen(
  server,
  { url: `${BASE}/marcos` },
  '#marcos-titulo',
  DESKTOP,
  pressing('.list dv-disclosure summary'),
);
export const MarcoAbertoCelular: StoryObj = screen(
  server,
  { url: `${BASE}/marcos` },
  '#marcos-titulo',
  CELULAR,
  pressing('.list dv-disclosure summary'),
);
