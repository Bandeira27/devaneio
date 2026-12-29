import { ACCOUNT_SECTIONS, type AccountSectionId } from '@core/account/account-sections';
import { NEW_CAMPAIGN } from '@core/catalog/created-campaign';
import type { StoredRole } from '@core/session/session-store';
import type { IconName } from '@shared/ui/icon/icon';
import { EDITOR, PLAY, pathOf, type NavGroup } from './campaign-parts';

/** Um item da barra: o rótulo, o ícone e o destino (os comandos do `routerLink`, já com a campanha ou a mesa). */
export interface SidebarItem {
  /** Identifica o item na lista (único em toda a barra). */
  id: string;
  label: string;
  icon: IconName;
  link: string[];
  /** O trecho da página a que ele leva. */
  fragment?: string;
  /** Só fica "atual" na rota exata (a visão geral é prefixo das outras). */
  exact: boolean;
}

/** Itens da barra que andam juntos, com o título do grupo. */
export interface SidebarGroup {
  title: string;
  items: SidebarItem[];
}

/** Uma campanha na barra: sempre a entrada dela e, só se for a ativa, os grupos de partes que ela abre. */
export interface SidebarCampaign {
  id: string;
  title: string;
  /** Para onde a entrada leva: a visão geral (ou o começo do roteiro, na campanha nova). */
  link: string[];
  active: boolean;
  groups: SidebarGroup[];
}

/** Tudo que a barra mostra, de cima para baixo. Os campos que dependem de quem olha vêm `null`. */
export interface SidebarModel {
  start: SidebarGroup;
  campaigns: SidebarCampaign[];
  /** A campanha nova (só para quem o editor atende). */
  create: SidebarCampaign | null;
  /** A mesa aberta (só dentro de `/mesa/:tableId`). */
  table: SidebarGroup | null;
  /** O que é da máquina do servidor (só para quem o editor atende). */
  footer: SidebarGroup | null;
}

/** O que `buildSidebar` precisa saber: o endereço atual, o catálogo, o que o navegador guarda e o que o editor atende. */
export interface SidebarInput {
  /** O endereço da página, com ou sem busca e âncora. */
  url: string;
  campaigns: readonly { id: string; title: string }[];
  /** O editor atende este navegador? Sem ele, a barra não oferece o roteiro, a campanha nova nem a configuração. */
  editorAvailable: boolean;
  /** Quantos rascunhos de campanha há; o item deles só existe se houver algum. */
  drafts?: number;
  /** A mesa guardada neste navegador mais recentemente, para "Continuar". */
  latestTable: { tableId: string; title: string } | null;
  /** O papel de quem olha na mesa, ou `null` se este navegador não guarda a mesa. */
  tableRole: (tableId: string) => StoredRole | null;
  /** Há uma conta aberta? Só ela tem as seções da conta; quem não entrou vê o início de sempre dentro de `/conta`. */
  accountSignedIn?: boolean;
}

const CAMPAIGN_PATH = /^\/c\/([^/]+)/;
const ACCOUNT_PATH = /^\/conta(?:\/|$)/;
const TABLE_PATH = /^\/mesa\/([a-f0-9]{16})(?:\/|$)/;

/** Monta o que a barra lateral mostra para quem está neste endereço, com o que o navegador e o servidor permitem a essa pessoa. */
export function buildSidebar(input: SidebarInput): SidebarModel {
  const path = pathOf(input.url);
  const activeId = CAMPAIGN_PATH.exec(path)?.[1] ?? null;
  const tableId = TABLE_PATH.exec(path)?.[1] ?? null;
  const known = input.campaigns.some((campaign) => campaign.id === activeId);

  const campaigns = input.campaigns.map((campaign): SidebarCampaign => {
    const active = campaign.id === activeId;
    const parts = input.editorAvailable ? { ...PLAY, items: [...PLAY.items, EDITOR] } : PLAY;
    return {
      id: campaign.id,
      title: campaign.title,
      link: ['/c', campaign.id],
      active,
      groups: active ? [groupOf(campaign.id, parts)] : [],
    };
  });
  const creating = activeId === NEW_CAMPAIGN && !known;

  return {
    start: startGroup(input, tableId),
    campaigns,
    create: input.editorAvailable
      ? {
          id: NEW_CAMPAIGN,
          title: 'Nova campanha',
          link: ['/c', NEW_CAMPAIGN, 'roteiro'],
          active: creating,
          groups: [], // só o editor, que é a própria entrada
        }
      : null,
    table: tableId === null ? null : tableGroup(tableId, input.tableRole(tableId)),
    footer: input.editorAvailable
      ? {
          title: 'Configuração',
          items: [
            {
              id: 'footer:settings',
              label: 'Configuração',
              icon: 'say',
              link: ['/configuracao'],
              exact: false,
            },
          ],
        }
      : null,
  };
}

/** O ícone de cada seção da conta na barra. */
const ACCOUNT_ICONS: Record<AccountSectionId, IconName> = {
  perfil: 'person',
  mesas: 'table',
  amigos: 'talk',
  convites: 'mail',
  personagens: 'sheet',
};

/**
 * O início da barra. Dentro da conta (com uma conta aberta) ele vira o grupo "Conta": a saída para as campanhas e as
 * seções, como o grupo da mesa aberta. "Continuar" some dentro da própria mesa: o grupo "Mesa atual" já leva a ela.
 */
function startGroup(input: SidebarInput, openTableId: string | null): SidebarGroup {
  if (input.accountSignedIn === true && ACCOUNT_PATH.test(pathOf(input.url))) {
    return {
      title: 'Conta',
      items: [
        {
          id: 'account:back',
          label: 'Voltar às campanhas',
          icon: 'back',
          link: ['/'],
          exact: true,
        },
        ...ACCOUNT_SECTIONS.map((section): SidebarItem => ({
          id: `account:${section.id}`,
          label: section.label,
          icon: ACCOUNT_ICONS[section.id],
          link: ['/conta', section.id],
          exact: false,
        })),
      ],
    };
  }
  const items: SidebarItem[] = [
    { id: 'start:campaigns', label: 'Campanhas', icon: 'book', link: ['/'], exact: true },
  ];
  if (input.editorAvailable && (input.drafts ?? 0) > 0) {
    items.push({
      id: 'start:drafts',
      label: `Rascunhos (${input.drafts})`,
      icon: 'scroll',
      link: ['/'],
      fragment: 'rascunhos',
      exact: true,
    });
  }
  if (input.latestTable !== null && input.latestTable.tableId !== openTableId) {
    items.push({
      id: 'start:continue',
      label: `Continuar: ${input.latestTable.title}`,
      icon: 'go',
      link: ['/mesa', input.latestTable.tableId],
      exact: false,
    });
  }
  return { title: 'Início', items };
}

function tableGroup(tableId: string, role: StoredRole | null): SidebarGroup {
  const base = ['/mesa', tableId];
  const items: SidebarItem[] = [
    { id: 'table:play', label: 'Mesa', icon: 'table', link: base, exact: true },
    { id: 'table:book', label: 'Livro', icon: 'book', link: [...base, 'livro'], exact: false },
    {
      id: 'table:sheet',
      label: 'Seu personagem',
      icon: 'person',
      link: [...base, 'ficha'],
      exact: false,
    },
  ];
  if (role === 'host') {
    items.push({
      id: 'table:invite',
      label: 'Convidar',
      icon: 'add',
      link: [...base, 'convite'],
      exact: false,
    });
  }
  return { title: 'Mesa atual', items };
}

function groupOf(campaignId: string, group: NavGroup): SidebarGroup {
  return {
    title: group.title,
    items: group.items.map((item) => ({
      id: `campaign:${campaignId}:${item.path.join('/') || 'visao-geral'}`,
      label: item.label,
      icon: item.icon,
      link: ['/c', campaignId, ...item.path],
      exact: item.exact,
    })),
  };
}
