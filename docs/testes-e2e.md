# Testes ponta a ponta

Os testes em `frontend/app/e2e/` abrem o app Angular já construído num Chrome de verdade e o fazem falar com o
servidor Python de verdade. Cobrem o que nenhum teste de unidade vê: a soma de navegador, SPA, API HTTP, banco e o
fluxo ao vivo entre duas pessoas.

## O que rodam

- **O app construído** (`npm run build`), servido pelo próprio servidor da mesa (`--web`), na porta `8799`
  (`E2E_PORT` troca).
- **Sem LLM** (`--sem-llm`): os fluxos usam só os botões da mesa. O mestre de IA tem testes próprios no backend, com
  servidor falso; aqui ele não entra.
- **Pastas descartáveis**: `e2e/serve.mjs` copia `campaigns/` para uma pasta temporária e grava as mesas noutra, que
  somem ao fim. Nada do que o teste faz (nem no editor) toca `campaigns/` ou `mesas/`.
- **O Chrome do sistema** (`channel: 'chrome'`): nenhum navegador é baixado só para o teste.

## Como rodar

```bash
cd frontend/app && npm run build   # o teste serve o build; refaça-o depois de mudar o app
cd frontend/app && npm run test:e2e
```

`E2E_VERBOSE=1` mostra o log de acesso do servidor. Uma falha guarda o _trace_ em
`frontend/app/node_modules/.cache/e2e-results/` (`npx playwright show-trace <trace.zip>`). O `scripts/check` completo
roda o tipo (`typecheck:e2e`) e os testes; sem Chrome, em CI é erro e, fora dele, um `SKIP` visível.

## Fluxos cobertos

| Arquivo                | Fluxo                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------- |
| `mesa.e2e.ts`          | Anfitrião cria mesa e personagem, inicia a campanha e muda de cena                                            |
|                        | Convidado entra pelo link, cria o personagem; o grupo cresce na sala; a partida começa para os dois           |
|                        | Anfitrião pausa, retoma e encerra; o convidado vê cada mudança sem recarregar                                 |
|                        | Código de convite errado não deixa entrar                                                                     |
|                        | Quem entra com a campanha já iniciada cai direto no jogo                                                      |
|                        | Conversar com um NPC por um assunto do autor, sem LLM: sem campo livre, e a fala chega ao feed dos dois       |
| `barra-lateral.e2e.ts` | A barra recolhe e lembra a escolha, a gaveta do celular, e o painel do anfitrião que flutua sem mexer na mesa |
| `folha.e2e.ts`         | No celular, fechar a folha do pé roda a animação de saída                                                     |
|                        | No celular a conversa é uma folha: abre sem focar o campo, envia e fecha com Esc                              |
| `editor.e2e.ts`        | Monta local, NPC, fato e marco com condição sem sair do Mundo, finaliza e reabre igual                        |
| `editor.e2e.ts`        | Monta uma regra e uma ação só pelo teclado, desfaz, finaliza e reabre igual                                   |
|                        | No mapa, cria um local, liga com dois cliques, desfaz, liga pelo teclado, finaliza e reabre                   |
|                        | Escolher um cartão do mapa não faz a página pular; no celular, ela vai à ficha                                |
|                        | Monta e testa uma regra com "se falhar" e "senão", finaliza, reabre e a vê acontecer na mesa                  |
|                        | Escreve condições de item, humor, fato, marco e atributo, testa, finaliza e a regra dispara na mesa           |
|                        | Abrir uma campanha finalizada não a muda                                                                      |
|                        | No celular, uma coluna por vez e Salvar ao alcance                                                            |
|                        | Para no meio com um erro, recarrega, continua pela tela Rascunhos, finaliza e apaga outro                     |
|                        | Trocar de aba ou de item não mostra a chave nem vira a página                                                 |

## Escrevendo um teste novo

- O servidor é **um só** para todos os testes: cada teste cria a própria mesa e não presume o servidor vazio. Vá
  direto à rota por hash (`/#/c/sombra-do-vale/nova-mesa`), porque a visão geral da campanha muda quando já há mesas.
- Quem joga é um **contexto de navegador** (`browser.newContext()`): o `localStorage` de cada um guarda o acesso a
  uma mesa, e o do anfitrião o levaria direto à mesa em vez do formulário de entrada.
- Procure por **papel e nome acessível** (`getByRole`, `getByLabel`), como um leitor de tela faria; classe de CSS não.
- Espere pelo **resultado visível** (`expect(...).toBeVisible()`), nunca por `waitForTimeout`. O cartão da cena
  espera a história terminar de aparecer (`table.reveal.ts`), então mudanças de cena pedem um prazo maior.
- Sem `skip` nem `fixme` para fazer o portão passar ([rule 07](../.agents/rules/07-qualidade-e-supressoes.md)).
