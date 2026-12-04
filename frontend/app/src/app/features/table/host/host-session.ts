import { Injectable, inject, signal } from '@angular/core';
import { ApiClient } from '@core/api/api-client';
import { TableStore } from '../table.store';
import { CopilotActions } from './copilot.actions';

/**
 * O que o painel do anfitrião guarda enquanto a mesa está aberta, esteja ele aberto ou não: se está aberto e a conversa
 * com o copiloto. Vive no quadro da mesa, e não no componente do painel, porque o painel é destruído ao fechar e a
 * resposta não pode se perder. Só na memória da página.
 */
@Injectable()
export class HostSession {
  /** O painel está aberto? Sempre começa fechado: o conteúdo é privado. */
  readonly open = signal(false);
  /** A rota antiga do painel pede para abrir o painel; a página da mesa atende e baixa o pedido. */
  readonly requested = signal(false);
  private readonly store = inject(TableStore);
  readonly copilot = new CopilotActions(inject(ApiClient), () => this.store.tableId());
}
