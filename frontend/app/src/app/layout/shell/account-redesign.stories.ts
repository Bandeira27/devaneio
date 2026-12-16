import { provideLocationMocks } from '@angular/common/testing';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  effect,
  inject,
  input,
  model,
  output,
} from '@angular/core';
import { provideRouter, Router, RouterLink } from '@angular/router';
import type { Meta, StoryObj } from '@storybook/angular-vite';
import { story } from '../../testing/story';
import { CELULAR, DESKTOP } from '../../testing/screen';
import { DvSidebar } from '../sidebar/sidebar';
import { buildSidebar, type SidebarModel } from '../sidebar/sidebar-nav';
import { DvBadge } from '../../shared/ui/badge/badge';
import { DvBrand } from '../../shared/ui/brand/brand';
import { DvButton } from '../../shared/ui/button/button';
import { DvDisclosure } from '../../shared/ui/disclosure/disclosure';
import { DvField } from '../../shared/ui/field/field';
import { DvInput } from '../../shared/ui/field/input';
import { DvIcon, type IconName } from '../../shared/ui/icon/icon';
import { DvNotice } from '../../shared/ui/notice/notice';
import { DvRecord } from '../../shared/ui/record/record';

/**
 * Protótipo da conta redesenhada (#117, subtarefa de design #118): o menu da conta à direita do cabeçalho, a entrada
 * em uma tela só e a conta aberta em seções, navegadas pela barra lateral. A tela de verdade ainda é a de `/conta`:
 * aqui a moldura é montada com os componentes de hoje (a barra lateral é a de verdade) e dados falsos. O dropdown da
 * conta é um padrão novo (`dv-action-menu` na rule 13), então ele existe só nesta story. Referência de organização:
 * o menu do usuário num cabeçalho e a tela de conta do ClickUp, sem copiar o visual.
 */
type Account = 'guest' | 'signed' | 'insecure' | 'unavailable';
type Section = 'perfil' | 'mesas' | 'amigos' | 'convites' | 'personagens';
type LoginMode = 'login' | 'signup' | 'recover';

const USER = { name: 'Lia Marques', handle: 'lia' };
const CATALOG = [
  { id: 'vale', title: 'A Sombra do Vale' },
  { id: 'mar', title: 'Mar de Cinzas' },
];

const SECTIONS: { id: Section; label: string; icon: IconName }[] = [
  { id: 'perfil', label: 'Perfil', icon: 'person' },
  { id: 'mesas', label: 'Minhas mesas', icon: 'table' },
  { id: 'amigos', label: 'Amigos', icon: 'talk' },
  { id: 'convites', label: 'Convites', icon: 'mail' },
  { id: 'personagens', label: 'Meus personagens', icon: 'sheet' },
];

/** A barra lateral de hoje; dentro da conta, o grupo do início vira o grupo "Conta", com as seções. */
function sidebarModel(inAccount: boolean): SidebarModel {
  const base = buildSidebar({
    url: '/',
    campaigns: CATALOG,
    editorAvailable: false,
    latestTable: null,
    tableRole: () => null,
  });
  if (!inAccount) {
    return base;
  }
  return {
    ...base,
    start: {
      title: 'Conta',
      items: [
        {
          id: 'account:back',
          label: 'Voltar às campanhas',
          icon: 'back',
          link: ['/'],
          exact: true,
        },
        ...SECTIONS.map((section) => ({
          id: `account:${section.id}`,
          label: section.label,
          icon: section.icon,
          link: ['/conta', section.id],
          exact: false,
        })),
      ],
    },
  };
}

/** O que a rota curinga renderiza: nada. A moldura desenha a tela; a rota só existe para a barra marcar a seção atual. */
@Component({ selector: 'dv-demo-account-blank', template: '' })
class DemoBlank {}

/** O dropdown da conta: o botão com o avatar genérico, o nome e o usuário, e o menu que ele abre. */
@Component({
  selector: 'dv-demo-account-menu',
  imports: [RouterLink, DvIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:click)': 'outside($event)',
    '(document:keydown.escape)': 'open.set(false)',
  },
  template: `
    <button
      type="button"
      class="acct"
      aria-haspopup="menu"
      [attr.aria-expanded]="open()"
      (click)="open.set(!open())"
    >
      <span class="avatar"><dv-icon name="person" size="md" /></span>
      <span class="who">
        <span class="who__name">{{ user.name }}</span>
        <span class="who__handle">&#64;{{ user.handle }}</span>
      </span>
      <dv-icon name="down" size="sm" />
    </button>
    @if (open()) {
      <div class="menu" role="menu" aria-label="Conta">
        <div class="menu__head">
          <span class="who__name">{{ user.name }}</span>
          <span class="who__handle">&#64;{{ user.handle }}</span>
        </div>
        @for (item of items; track item.id) {
          <a class="menu__item" role="menuitem" [routerLink]="['/conta', item.id]">
            <dv-icon [name]="item.icon" size="sm" />{{ item.label }}
          </a>
        }
        <div class="menu__sep" role="separator"></div>
        <button type="button" class="menu__item menu__item--out" role="menuitem">
          <dv-icon name="back" size="sm" />Sair
        </button>
      </div>
    }
  `,
  styles: `
    :host {
      position: relative;
      display: block;
    }
    .acct {
      display: flex;
      align-items: center;
      gap: var(--dv-space-2);
      min-height: var(--dv-touch);
      padding: 0 var(--dv-space-2);
      border: var(--dv-border-width) solid transparent;
      background: transparent;
      color: var(--dv-text);
      font: inherit;
      cursor: pointer;
    }
    .acct:hover,
    .acct[aria-expanded='true'] {
      border-color: var(--dv-border-control);
      background: var(--dv-surface-hover);
    }
    .avatar {
      display: grid;
      place-items: center;
      width: 2.25rem;
      height: 2.25rem;
      border: var(--dv-border-width-strong) solid var(--dv-bronze);
      background: var(--dv-surface-2);
      color: var(--dv-text-muted);
    }
    .who {
      display: none;
      text-align: start;
      line-height: 1.25;
    }
    @media (min-width: 40rem) {
      .who {
        display: grid;
      }
    }
    .who__name {
      display: block;
    }
    .who__handle {
      display: block;
      color: var(--dv-text-muted);
      font-family: var(--dv-font-note);
      font-size: var(--dv-text-note);
    }
    .menu {
      position: absolute;
      inset-inline-end: 0;
      top: calc(100% + var(--dv-space-2));
      z-index: var(--dv-z-float);
      display: grid;
      min-width: 16rem;
      max-width: calc(100vw - 2 * var(--dv-gutter));
      border: var(--dv-border-width-strong) solid var(--dv-bronze);
      background: var(--dv-surface-1);
      box-shadow: var(--dv-shadow-float);
    }
    .menu__head {
      display: grid;
      padding: var(--dv-space-3) var(--dv-space-4);
      border-bottom: var(--dv-border-width) solid var(--dv-line);
    }
    .menu__item {
      display: flex;
      align-items: center;
      gap: var(--dv-space-3);
      min-height: var(--dv-touch);
      padding: 0 var(--dv-space-4);
      border: 0;
      background: transparent;
      color: var(--dv-text);
      font: inherit;
      text-decoration: none;
      text-align: start;
      cursor: pointer;
    }
    .menu__item:hover {
      background: var(--dv-surface-hover);
    }
    .menu__item--out {
      color: var(--dv-danger);
    }
    .menu__sep {
      border-top: var(--dv-border-width) solid var(--dv-line);
    }
  `,
})
class DemoAccountMenu {
  readonly open = model(false);
  protected readonly user = USER;
  /** O menu é a porta: "Minha conta" leva ao perfil, e "Minhas mesas" fica só na barra (já há a página Mesas da campanha). */
  protected readonly items = SECTIONS.filter((section) => section.id !== 'mesas').map((section) =>
    section.id === 'perfil' ? { ...section, label: 'Minha conta' } : section,
  );
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected outside(event: Event): void {
    if (!this.host.nativeElement.contains(event.target as Node)) {
      this.open.set(false);
    }
  }
}

/** O cabeçalho: o botão da barra e a marca à esquerda, a conta à direita, e o aviso de conta indisponível em accordion. */
@Component({
  selector: 'dv-demo-account-header',
  imports: [RouterLink, DvBrand, DvButton, DvDisclosure, DvIcon, DemoAccountMenu],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="bar">
      <div class="bar__inner">
        <button
          type="button"
          dvButton
          class="bar__toggle"
          aria-label="Abrir a barra lateral"
          (click)="sidebarToggle.emit()"
        >
          <dv-icon name="panel" />
        </button>
        <a class="bar__brand" routerLink="/" aria-label="Devaneio, início"><dv-brand /></a>
        <div class="bar__account">
          @switch (account()) {
            @case ('signed') {
              <dv-demo-account-menu [(open)]="menuOpen" />
            }
            @case ('guest') {
              <a dvButton routerLink="/conta"><dv-icon name="person" size="sm" />Entrar</a>
            }
            @default {
              <span class="bar__off"><dv-icon name="warn" size="sm" />Sem conta aqui</span>
            }
          }
        </div>
      </div>
      @if (account() === 'insecure' || account() === 'unavailable') {
        <div class="bar__why">
          <dv-disclosure
            [label]="
              account() === 'insecure'
                ? 'Por que não dá para entrar neste endereço?'
                : 'Este servidor não tem contas'
            "
            [(open)]="whyOpen"
          >
            <p class="dv-note">
              @if (account() === 'insecure') {
                Este endereço não é seguro, e o servidor só aceita contas em HTTPS ou no próprio
                computador dele: uma senha não pode viajar aberta pela rede. Peça a quem hospeda que
                ponha o servidor atrás de HTTPS. Enquanto isso você joga como convidado, só com o
                link do convite.
              } @else {
                Quem hospeda não ligou as contas. Você joga como convidado, só com o link do
                convite.
              }
            </p>
          </dv-disclosure>
        </div>
      }
    </header>
  `,
  styles: `
    .bar {
      position: relative;
      z-index: var(--dv-z-sticky);
      padding: var(--dv-space-3) var(--dv-gutter);
      background: var(--dv-surface-0);
      border-bottom: var(--dv-border-width-strong) solid var(--dv-bronze-low);
    }
    .bar__inner {
      display: flex;
      align-items: center;
      gap: var(--dv-space-3);
    }
    .bar__toggle {
      border-color: transparent;
      color: var(--dv-text-muted);
    }
    .bar__brand {
      display: inline-flex;
      align-items: center;
      min-height: var(--dv-touch);
      text-decoration: none;
    }
    @media (min-width: 56rem) {
      .bar__brand {
        display: none;
      }
    }
    .bar__account {
      margin-inline-start: auto;
    }
    .bar__off {
      display: inline-flex;
      align-items: center;
      gap: var(--dv-space-2);
      color: var(--dv-text-muted);
      font-family: var(--dv-font-note);
      font-size: var(--dv-text-note);
    }
    .bar__why {
      padding-top: var(--dv-space-2);
    }
  `,
})
class DemoAccountHeader {
  readonly account = input<Account>('signed');
  readonly menuOpen = model(false);
  readonly whyOpen = model(false);
  readonly sidebarToggle = output();
}

/** A moldura do app: a barra lateral de hoje à esquerda (a partir de 56rem; no celular, a gaveta), o cabeçalho e a página. */
@Component({
  selector: 'dv-demo-account-frame',
  imports: [DvSidebar, DemoAccountHeader],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="frame">
      <dv-sidebar
        class="frame__side"
        [class.frame__side--drawer]="drawer()"
        [model]="model()"
        [collapsed]="false"
      />
      @if (drawer()) {
        <div class="frame__scrim"></div>
      }
      <div class="frame__column">
        <dv-demo-account-header
          [account]="account()"
          [(menuOpen)]="menuOpen"
          [(whyOpen)]="whyOpen"
        />
        <main class="frame__main"><ng-content /></main>
      </div>
    </div>
  `,
  styles: `
    .frame {
      position: relative;
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      min-height: 100dvh;
      overflow: clip;
      background: var(--dv-surface-0);
    }
    .frame__side {
      display: none;
    }
    .frame__side--drawer {
      display: block;
      position: fixed;
      inset-block: 0;
      inset-inline-start: 0;
      z-index: var(--dv-z-overlay);
      max-width: 85vw;
    }
    .frame__scrim {
      position: fixed;
      inset: 0;
      z-index: var(--dv-z-panel);
      background: var(--dv-scrim);
    }
    @media (min-width: 56rem) {
      .frame {
        grid-template-columns: auto minmax(0, 1fr);
      }
      .frame__side {
        display: block;
        position: sticky;
        top: 0;
        align-self: start;
        height: 100dvh;
      }
    }
    .frame__column {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .frame__main {
      flex: 1;
      padding: var(--dv-space-6) var(--dv-gutter);
    }
  `,
})
class DemoAccountFrame {
  readonly account = input<Account>('signed');
  readonly inAccount = input(false);
  readonly drawer = input(false);
  readonly menuOpen = model(false);
  readonly whyOpen = model(false);

  protected model(): SidebarModel {
    return sidebarModel(this.inAccount());
  }
}

/** A entrada: só o login; o cadastro e a recuperação são a mesma tela com outro formulário e um texto de volta. */
@Component({
  selector: 'dv-demo-account-login',
  imports: [DvButton, DvField, DvInput, DvIcon, DvNotice],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="entry dv-stack">
      <header class="dv-stack">
        <h1 class="dv-display" tabindex="-1">{{ title() }}</h1>
        <p class="dv-lede">{{ lede() }}</p>
      </header>
      <form class="dv-card dv-stack" novalidate (submit)="$event.preventDefault()">
        @if (mode() === 'recover') {
          <dv-field label="Usuário">
            <input dvInput type="text" autocomplete="username" />
          </dv-field>
          <dv-field label="Código de recuperação">
            <input dvInput type="text" autocomplete="off" />
          </dv-field>
          <dv-field label="Senha nova" hint="De 8 a 128 caracteres.">
            <input dvInput type="password" autocomplete="new-password" />
          </dv-field>
        } @else {
          <dv-field
            label="Usuário"
            [hint]="
              mode() === 'signup'
                ? 'De 3 a 24 letras minúsculas, números, hífen ou sublinhado. É assim que você entra.'
                : ''
            "
          >
            <input dvInput type="text" autocomplete="username" />
          </dv-field>
          @if (mode() === 'signup') {
            <dv-field
              label="Nome para mostrar"
              hint="O que os outros veem. Em cada mesa você ainda escolhe como ser chamado."
            >
              <input dvInput type="text" autocomplete="nickname" />
            </dv-field>
          }
          <dv-field label="Senha" [hint]="mode() === 'signup' ? 'De 8 a 128 caracteres.' : ''">
            <input dvInput type="password" autocomplete="current-password" />
          </dv-field>
          @if (mode() === 'login') {
            <p class="aside"><button type="button" class="linky">Esqueci a senha</button></p>
          }
        }
        @if (error()) {
          <dv-notice kind="error">{{ error() }}</dv-notice>
        }
        <button dvButton="primary" type="submit">
          <dv-icon name="go" size="sm" />{{ submit() }}
        </button>
      </form>
      <p class="switch dv-note">
        @switch (mode()) {
          @case ('login') {
            Ainda não tem conta? <button type="button" class="linky">Criar conta</button>
          }
          @case ('signup') {
            Já tem conta? <button type="button" class="linky">Entrar</button>
          }
          @default {
            <button type="button" class="linky">Voltar para entrar</button>
          }
        }
      </p>
      <p class="dv-note">Quem prefere continua jogando como convidado, só com o link do convite.</p>
    </div>
  `,
  styles: `
    .entry {
      max-width: 28rem;
      margin-inline: auto;
    }
    .aside {
      margin: 0;
      text-align: end;
    }
    .switch {
      margin: 0;
    }
    .linky {
      padding: 0;
      border: 0;
      background: none;
      color: var(--dv-accent);
      font: inherit;
      text-decoration: underline;
      cursor: pointer;
    }
    .linky:hover {
      color: var(--dv-accent-hover);
    }
  `,
})
class DemoAccountLogin {
  readonly mode = input<LoginMode>('login');
  readonly error = input('');

  protected title(): string {
    return { login: 'Entrar', signup: 'Criar conta', recover: 'Recuperar o acesso' }[this.mode()];
  }
  protected lede(): string {
    return {
      login: 'Com uma conta você entra nas suas mesas de qualquer navegador.',
      signup: 'Com uma conta você entra nas suas mesas de qualquer navegador.',
      recover:
        'Use o código de recuperação que você guardou ao criar a conta. Ele vale uma vez. Sem ele, quem hospeda o servidor pode redefinir a sua senha pelo computador dele.',
    }[this.mode()];
  }
  protected submit(): string {
    return { login: 'Entrar', signup: 'Criar conta', recover: 'Definir senha e entrar' }[
      this.mode()
    ];
  }
}

/** Uma seção da conta: título, e grupos de informação com título, em linhas de rótulo e valor ou ação. */
@Component({
  selector: 'dv-demo-account-section',
  imports: [DvBadge, DvButton, DvField, DvIcon, DvInput, DvRecord],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page dv-stack">
      @switch (section()) {
        @case ('perfil') {
          <header class="dv-stack">
            <h1 class="dv-display" tabindex="-1">Perfil</h1>
            <p class="dv-lede">O que os outros veem de você e como você entra neste servidor.</p>
          </header>
          <section class="group" aria-labelledby="g-perfil">
            <h2 class="dv-section" id="g-perfil">Perfil</h2>
            <p class="dv-note">Suas informações pessoais e o acesso à conta.</p>
            <div class="dv-card rows">
              <div class="row">
                <div>
                  <span class="row__label">Avatar</span>
                  <span class="row__hint dv-note">Um avatar padrão por enquanto.</span>
                </div>
                <span class="avatar"><dv-icon name="person" size="md" /></span>
              </div>
              <div class="row">
                <span class="row__label">Nome para mostrar</span>
                <span class="row__value">
                  {{ user.name }}
                  <button dvButton dvSize="sm" type="button">Editar</button>
                </span>
              </div>
              <div class="row">
                <span class="row__label">Usuário</span>
                <span class="row__value">
                  <dv-badge tone="ok" icon="check">Conectado</dv-badge>
                  &#64;{{ user.handle }}
                </span>
              </div>
              <div class="row">
                <span class="row__label">Senha</span>
                <button dvButton dvSize="sm" type="button">Alterar</button>
              </div>
            </div>
          </section>
          <section class="group" aria-labelledby="g-aparelhos">
            <h2 class="dv-section" id="g-aparelhos">Aparelhos conectados</h2>
            <p class="dv-note">Onde a sua conta está aberta agora.</p>
            <ul class="dv-records" role="list">
              <dv-record name="Firefox no computador">
                <dv-badge dvRecordMeta tone="info">este aparelho</dv-badge>
                <span dvRecordMeta class="dv-note">visto agora</span>
                <button dvRecordActions dvButton dvSize="sm" type="button">
                  Sair deste aparelho
                </button>
              </dv-record>
              <dv-record name="Celular">
                <span dvRecordMeta class="dv-note">visto há 2 dias</span>
                <button dvRecordActions dvButton dvSize="sm" type="button">Desconectar</button>
              </dv-record>
            </ul>
            <div class="dv-card rows">
              <div class="row">
                <div>
                  <span class="row__label">Os outros aparelhos</span>
                  <span class="row__hint dv-note">Pede a sua senha.</span>
                </div>
                <button dvButton dvSize="sm" type="button">Desconectar todos</button>
              </div>
            </div>
          </section>
        }
        @case ('mesas') {
          <header class="dv-stack">
            <h1 class="dv-display" tabindex="-1">Minhas mesas</h1>
            <p class="dv-lede">As mesas guardadas na conta abrem de qualquer navegador.</p>
          </header>
          <section class="group" aria-labelledby="g-mesas">
            <h2 class="dv-section" id="g-mesas">Na sua conta (2)</h2>
            <ul class="dv-records" role="list">
              <dv-record name="Noite no Vale">
                <dv-badge dvRecordMeta tone="info">anfitrião</dv-badge>
                <span dvRecordMeta class="dv-note">como Lia</span>
                <button dvRecordActions dvButton="primary" dvSize="sm" type="button">
                  <dv-icon name="go" size="sm" />Abrir
                </button>
              </dv-record>
              <dv-record name="Mar de Cinzas, sábado">
                <dv-badge dvRecordMeta>jogador</dv-badge>
                <span dvRecordMeta class="dv-note">como Lia</span>
                <button dvRecordActions dvButton="primary" dvSize="sm" type="button">
                  <dv-icon name="go" size="sm" />Abrir
                </button>
              </dv-record>
            </ul>
          </section>
          <section class="group" aria-labelledby="g-guardar">
            <h2 class="dv-section" id="g-guardar">Guardar suas mesas na conta</h2>
            <p class="dv-note">
              Estas mesas abrem neste navegador por um link de convidado. Guardadas na conta, abrem
              de qualquer navegador onde você entrar.
            </p>
            <ul class="dv-records" role="list">
              <dv-record name="A Torre Que Esqueceu">
                <dv-badge dvRecordMeta>jogador</dv-badge>
                <button dvRecordActions dvButton dvSize="sm" type="button">
                  <dv-icon name="save" size="sm" />Guardar na conta
                </button>
              </dv-record>
            </ul>
          </section>
        }
        @case ('amigos') {
          <header class="dv-stack">
            <h1 class="dv-display" tabindex="-1">Amigos</h1>
            <p class="dv-lede">Quem você chama para a mesa sem mandar link.</p>
          </header>
          <section class="group" aria-labelledby="g-pedir">
            <h2 class="dv-section" id="g-pedir">Pedir amizade</h2>
            <div class="dv-card rows">
              <div class="row row--form">
                <dv-field label="Usuário" hint="O nome de usuário de quem você quer chamar.">
                  <input dvInput type="text" autocapitalize="none" />
                </dv-field>
                <button dvButton type="button">
                  <dv-icon name="mail" size="sm" />Enviar pedido
                </button>
              </div>
            </div>
          </section>
          @if (!empty()) {
            <section class="group" aria-labelledby="g-recebidos">
              <h2 class="dv-section" id="g-recebidos">Pedidos recebidos (1)</h2>
              <ul class="dv-records" role="list">
                <dv-record name="Rafa">
                  <span dvRecordMeta class="dv-note">&#64;rafa</span>
                  <button dvRecordActions dvButton="primary" dvSize="sm" type="button">
                    Aceitar
                  </button>
                  <button dvRecordActions dvButton dvSize="sm" type="button">Recusar</button>
                </dv-record>
              </ul>
            </section>
          }
          <section class="group" aria-labelledby="g-amigos">
            <h2 class="dv-section" id="g-amigos">
              Seus amigos
              @if (!empty()) {
                (2)
              }
            </h2>
            @if (empty()) {
              <p class="dv-note">
                Ninguém por aqui ainda. Quando alguém aceitar o seu pedido, a pessoa aparece nesta
                lista e você pode chamá-la para uma mesa direto.
              </p>
            } @else {
              <ul class="dv-records" role="list">
                <dv-record name="Bia">
                  <span dvRecordMeta class="dv-note">&#64;bia</span>
                  <button dvRecordActions dvButton dvSize="sm" type="button">Remover</button>
                </dv-record>
                <dv-record name="Caio">
                  <span dvRecordMeta class="dv-note">&#64;caio</span>
                  <button dvRecordActions dvButton dvSize="sm" type="button">Remover</button>
                </dv-record>
              </ul>
            }
          </section>
        }
        @case ('convites') {
          <header class="dv-stack">
            <h1 class="dv-display" tabindex="-1">Convites</h1>
            <p class="dv-lede">Amigos que chamaram você para uma mesa.</p>
          </header>
          <section class="group" aria-labelledby="g-convites">
            <h2 class="dv-section" id="g-convites">
              Convites para mesas
              @if (!empty()) {
                (1)
              }
            </h2>
            @if (empty()) {
              <p class="dv-note">
                Nenhum convite por enquanto. Quando um amigo chamar você para uma mesa, o convite
                aparece aqui.
              </p>
            } @else {
              <ul class="dv-records" role="list">
                <dv-record name="Noite no Vale">
                  <span dvRecordMeta class="dv-note">de Bia, para jogar como personagem novo</span>
                  <button dvRecordActions dvButton="primary" dvSize="sm" type="button">
                    Aceitar
                  </button>
                  <button dvRecordActions dvButton dvSize="sm" type="button">Recusar</button>
                </dv-record>
              </ul>
            }
          </section>
        }
        @case ('personagens') {
          <header class="dv-stack">
            <h1 class="dv-display" tabindex="-1">Meus personagens</h1>
            <p class="dv-lede">As cópias guardadas, para levar a uma mesa nova.</p>
          </header>
          <section class="group" aria-labelledby="g-personagens">
            <h2 class="dv-section" id="g-personagens">
              Guardados
              @if (!empty()) {
                (2)
              }
            </h2>
            @if (empty()) {
              <p class="dv-note">
                Nenhum personagem guardado. Na ficha de um personagem, use "Guardar na conta" e ele
                aparece aqui.
              </p>
            } @else {
              <ul class="dv-records" role="list">
                <dv-record name="Lia, a Rastreadora">
                  <span dvRecordMeta class="dv-note">Adaga, corda, tocha</span>
                  <button dvRecordActions dvButton dvSize="sm" type="button">Editar</button>
                  <button dvRecordActions dvButton="danger" dvSize="sm" type="button">
                    Apagar
                  </button>
                </dv-record>
                <dv-record name="Irmão Tomé">
                  <span dvRecordMeta class="dv-note">Cajado, símbolo sagrado</span>
                  <button dvRecordActions dvButton dvSize="sm" type="button">Editar</button>
                  <button dvRecordActions dvButton="danger" dvSize="sm" type="button">
                    Apagar
                  </button>
                </dv-record>
              </ul>
            }
          </section>
        }
      }
    </div>
  `,
  styles: `
    .page {
      max-width: 60rem; /* mais larga que a leitura (40rem): são linhas de rótulo e valor, não texto corrido */
      margin-inline: auto;
    }
    .group {
      display: grid;
      gap: var(--dv-space-3);
    }
    .group > h2,
    .group > p {
      margin: 0;
    }
    .rows {
      display: grid;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--dv-space-3);
      padding: var(--dv-space-3) var(--dv-space-2);
      border-top: var(--dv-border-width) solid var(--dv-line);
    }
    .row:first-child {
      border-top: 0;
    }
    .row--form {
      align-items: end;
    }
    .row--form dv-field {
      flex: 1 1 14rem;
    }
    .row__label {
      display: block;
    }
    .row__hint {
      display: block;
    }
    .row__value {
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--dv-space-3);
    }
    .avatar {
      display: grid;
      place-items: center;
      width: 2.75rem;
      height: 2.75rem;
      border: var(--dv-border-width-strong) solid var(--dv-bronze);
      background: var(--dv-surface-2);
      color: var(--dv-text-muted);
    }
  `,
})
class DemoAccountSection {
  readonly section = input<Section>('perfil');
  readonly empty = input(false);
  protected readonly user = USER;
}

/** A conta aberta: a moldura com a barra na conta e uma seção na página. */
@Component({
  selector: 'dv-demo-account-signed',
  imports: [DemoAccountFrame, DemoAccountSection],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dv-demo-account-frame
      account="signed"
      [inAccount]="true"
      [drawer]="drawer()"
      [menuOpen]="menu()"
    >
      <dv-demo-account-section [section]="section()" [empty]="empty()" />
    </dv-demo-account-frame>
  `,
})
class DemoAccountSigned {
  readonly section = input<Section>('perfil');
  readonly empty = input(false);
  readonly menu = input(false);
  readonly drawer = input(false);

  constructor() {
    const router = inject(Router);
    // A barra marca a seção atual pela rota: a story acompanha a seção que ela mostra.
    effect(() => void router.navigateByUrl(`/conta/${this.section()}`));
  }
}

/** Quem não está na conta: a moldura sem seções e a entrada (ou o aviso de conta indisponível). */
@Component({
  selector: 'dv-demo-account-visitor',
  imports: [DemoAccountFrame, DemoAccountLogin],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dv-demo-account-frame [account]="account()" [whyOpen]="why()">
      <dv-demo-account-login [mode]="mode()" [error]="error()" />
    </dv-demo-account-frame>
  `,
})
class DemoAccountVisitor {
  readonly account = input<Account>('guest');
  readonly mode = input<LoginMode>('login');
  readonly error = input('');
  readonly why = input(false);
}

const PROVIDERS = [provideRouter([{ path: '**', component: DemoBlank }]), provideLocationMocks()];
const IMPORTS = [DemoAccountSigned, DemoAccountVisitor, DemoBlank];
const READY = '.bar';

function screen(template: string, globals: typeof DESKTOP | typeof CELULAR): StoryObj {
  const base = story(IMPORTS, template, { providers: PROVIDERS, ready: READY });
  return { ...base, parameters: { ...base.parameters, layout: 'fullscreen' }, globals };
}

const meta: Meta = { title: 'Telas/Conta/Redesenho' };
export default meta;

// Cabeçalho e dropdown
/** Quem ainda não entrou: o "Entrar" à direita do cabeçalho, no lugar do menu. */
export const CabecalhoSemConta: StoryObj = screen(
  `<dv-demo-account-visitor account="guest" />`,
  DESKTOP,
);
export const CabecalhoSemContaCelular: StoryObj = screen(
  `<dv-demo-account-visitor account="guest" />`,
  CELULAR,
);

/** Com conta, o menu fechado: o avatar genérico, o nome e o usuário (no celular só o avatar). */
export const MenuFechado: StoryObj = screen(`<dv-demo-account-signed />`, DESKTOP);
export const MenuFechadoCelular: StoryObj = screen(`<dv-demo-account-signed />`, CELULAR);

/** O dropdown aberto: nome e usuário, as quatro áreas da conta e "Sair" em separado, na cor de perigo. */
export const MenuAberto: StoryObj = screen(`<dv-demo-account-signed [menu]="true" />`, DESKTOP);
export const MenuAbertoCelular: StoryObj = screen(
  `<dv-demo-account-signed [menu]="true" />`,
  CELULAR,
);

/** Endereço sem HTTPS: o aviso fica num accordion sob o cabeçalho, aberto aqui para ler. */
export const EnderecoInseguro: StoryObj = screen(
  `<dv-demo-account-visitor account="insecure" [why]="true" />`,
  DESKTOP,
);
export const EnderecoInseguroCelular: StoryObj = screen(
  `<dv-demo-account-visitor account="insecure" [why]="true" />`,
  CELULAR,
);

/** Servidor sem contas: o mesmo accordion, fechado, só com o título. */
export const SemContas: StoryObj = screen(
  `<dv-demo-account-visitor account="unavailable" />`,
  DESKTOP,
);
export const SemContasCelular: StoryObj = screen(
  `<dv-demo-account-visitor account="unavailable" />`,
  CELULAR,
);

// Entrada
/** O login: usuário, senha, "Esqueci a senha" junto da senha e o texto para criar conta embaixo. Sem abas. */
export const Entrar: StoryObj = screen(`<dv-demo-account-visitor />`, DESKTOP);
export const EntrarCelular: StoryObj = screen(`<dv-demo-account-visitor />`, CELULAR);

/** O cadastro: outro formulário na mesma tela, com o texto de volta para quem já tem conta. */
export const CriarConta: StoryObj = screen(`<dv-demo-account-visitor mode="signup" />`, DESKTOP);
export const CriarContaCelular: StoryObj = screen(
  `<dv-demo-account-visitor mode="signup" />`,
  CELULAR,
);

/** "Esqueci a senha": o código de recuperação, a senha nova e o caminho de volta. */
export const Recuperar: StoryObj = screen(`<dv-demo-account-visitor mode="recover" />`, DESKTOP);
export const RecuperarCelular: StoryObj = screen(
  `<dv-demo-account-visitor mode="recover" />`,
  CELULAR,
);

/** O servidor recusou a senha: a mensagem dele no formulário. */
export const SenhaRecusada: StoryObj = screen(
  `<dv-demo-account-visitor error="Usuário ou senha incorretos." />`,
  DESKTOP,
);
export const SenhaRecusadaCelular: StoryObj = screen(
  `<dv-demo-account-visitor error="Usuário ou senha incorretos." />`,
  CELULAR,
);

// Conta aberta, uma seção por vez
/** Perfil: o avatar, o nome, o usuário e a senha em linhas; os aparelhos conectados em outro grupo. */
export const Perfil: StoryObj = screen(`<dv-demo-account-signed section="perfil" />`, DESKTOP);
export const PerfilCelular: StoryObj = screen(
  `<dv-demo-account-signed section="perfil" />`,
  CELULAR,
);

/** No celular a barra é a gaveta: as seções da conta moram nela. */
export const GavetaCelular: StoryObj = screen(
  `<dv-demo-account-signed section="perfil" [drawer]="true" />`,
  CELULAR,
);

export const MinhasMesas: StoryObj = screen(`<dv-demo-account-signed section="mesas" />`, DESKTOP);
export const MinhasMesasCelular: StoryObj = screen(
  `<dv-demo-account-signed section="mesas" />`,
  CELULAR,
);

export const Amigos: StoryObj = screen(`<dv-demo-account-signed section="amigos" />`, DESKTOP);
export const AmigosCelular: StoryObj = screen(
  `<dv-demo-account-signed section="amigos" />`,
  CELULAR,
);
export const AmigosVazio: StoryObj = screen(
  `<dv-demo-account-signed section="amigos" [empty]="true" />`,
  DESKTOP,
);

export const Convites: StoryObj = screen(`<dv-demo-account-signed section="convites" />`, DESKTOP);
export const ConvitesCelular: StoryObj = screen(
  `<dv-demo-account-signed section="convites" />`,
  CELULAR,
);
export const ConvitesVazio: StoryObj = screen(
  `<dv-demo-account-signed section="convites" [empty]="true" />`,
  DESKTOP,
);

export const Personagens: StoryObj = screen(
  `<dv-demo-account-signed section="personagens" />`,
  DESKTOP,
);
export const PersonagensCelular: StoryObj = screen(
  `<dv-demo-account-signed section="personagens" />`,
  CELULAR,
);
export const PersonagensVazio: StoryObj = screen(
  `<dv-demo-account-signed section="personagens" [empty]="true" />`,
  DESKTOP,
);
