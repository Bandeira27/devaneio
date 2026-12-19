# Documentação do Devaneio

Aqui mora o que não cabe no [README](../README.md). Dois tipos de texto convivem: os de **referência** explicam como
as coisas são hoje, e os de **desenho** contam por que foram feitas assim.

## Como as coisas funcionam

| Assunto                                                       | Texto                                            |
| ------------------------------------------------------------- | ------------------------------------------------ |
| Ações do motor, diretor de narrativa e comandos do CLI        | [`motor.md`](motor.md)                           |
| Sistema de regras e como criar o seu                          | [`sistema-de-regras.md`](sistema-de-regras.md)   |
| Segredos, fatos e quando o jogo os revela                     | [`fatos-e-revelacoes.md`](fatos-e-revelacoes.md) |
| A IA: o que faz, o que nunca faz, configuração                | [`llm.md`](llm.md)                               |
| Como a prosa é gerada                                         | [`narracao.md`](narracao.md)                     |
| API HTTP da mesa em grupo                                     | [`api-http.md`](api-http.md)                     |
| Testes ponta a ponta (navegador + servidor reais)             | [`testes-e2e.md`](testes-e2e.md)                 |
| Segurança do servidor: o detalhe dos itens 12 a 26 da rule 05 | [`seguranca-servidor.md`](seguranca-servidor.md) |
| O que o dono já autorizou e o que está fora de escopo         | [`escopo.md`](escopo.md)                         |
| Como o trabalho se organiza no GitHub (Issues, Project)       | [`fluxo-no-github.md`](fluxo-no-github.md)       |

## Por que foram feitas assim

| Assunto                                                       | Texto                                                                      |
| ------------------------------------------------------------- | -------------------------------------------------------------------------- |
| O banco do servidor: o que vai nele e as premissas            | [`desenho-banco.md`](desenho-banco.md)                                     |
| O chat da mesa: mensagens do grupo, limites e fases           | [`desenho-chat.md`](desenho-chat.md)                                       |
| Para onde o projeto vai e em que ordem                        | [`rumo-extensibilidade.md`](rumo-extensibilidade.md)                       |
| Visibilidade e revelações pelo motor                          | [`desenho-visibilidade-revelacoes.md`](desenho-visibilidade-revelacoes.md) |
| Sistemas e narrações criados pelo usuário                     | [`desenho-sistemas-do-usuario.md`](desenho-sistemas-do-usuario.md)         |
| Copiloto do anfitrião                                         | [`desenho-copiloto.md`](desenho-copiloto.md)                               |
| Editor de campanhas (API, segurança, telas)                   | [`desenho-editor.md`](desenho-editor.md)                                   |
| Épico do editor: o autor no controle da campanha              | [`epico-editor.md`](epico-editor.md)                                       |
| Linguagem de regras do autor: recursos, regras, efeitos       | [`desenho-linguagem.md`](desenho-linguagem.md)                             |
| Ações próprias do autor: verbos montados com as primitivas    | [`desenho-acoes.md`](desenho-acoes.md)                                     |
| Barra lateral do anfitrião (copiloto, marcos, fatos, turno)   | [`desenho-painel-anfitriao.md`](desenho-painel-anfitriao.md)               |
| O Livro: consulta ao mundo e memória do que o grupo viu       | [`desenho-livro.md`](desenho-livro.md)                                     |
| Seu personagem: criação mais rica, ficha e edição             | [`desenho-personagem.md`](desenho-personagem.md)                           |
| Diálogo com NPC: falas, conversa livre, efeitos e memória     | [`desenho-dialogo.md`](desenho-dialogo.md)                                 |
| Desfecho da partida: resultado, resumo e próximos passos      | [`desenho-desfecho.md`](desenho-desfecho.md)                               |
| Contas de usuário: entrar de qualquer navegador, sessão       | [`desenho-contas.md`](desenho-contas.md)                                   |
| Jogar com amigos por HTTPS (proxy e túnel)                    | [`https-com-amigos.md`](https-com-amigos.md)                               |
| Servidor em contêiner (imagem, subir, atualizar, tarefas)     | [`servidor-em-conteiner.md`](servidor-em-conteiner.md)                     |
| Métricas do servidor (`--porta-metricas`, formato Prometheus) | [`metricas.md`](metricas.md)                                               |
| Barra lateral global de navegação (menus e construção)        | [`desenho-barra-lateral.md`](desenho-barra-lateral.md)                     |
| O app do jogador (visual, arquitetura, segurança)             | [`desenho-ui.md`](desenho-ui.md)                                           |
| Visual, componentes e catálogo do app                         | [`design-system.md`](design-system.md)                                     |
| Movimento: o que anima e por quê                              | [`movimento.md`](movimento.md)                                             |
| Como o app se comporta (estados, formulários, erros)          | [`padroes-de-interacao.md`](padroes-de-interacao.md)                       |
| Auditoria dos padrões de interface                            | [`auditoria-padroes.md`](auditoria-padroes.md)                             |

## O que já foi feito

A linha do tempo das etapas está na issue [Visão geral e histórico](https://github.com/Bandeira27/devaneio/issues/41).
