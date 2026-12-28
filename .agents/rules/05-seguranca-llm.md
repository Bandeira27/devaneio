# 05. Segurança e fronteira do LLM

O LLM é **entrada não confiável**. O que ele devolve é um palpite a validar, nunca uma ordem.

## Regras

1. **O LLM só propõe.** A proposta (`Proposal`, até 3 ações) tem allow-list: `check`, `attack`, `move`, `rest`.
   Dano e cura arbitrários e mudanças diretas de marcos ficam **fora**. Não ampliar a allow-list sem o dono.
2. **Toda proposta vira linha de comando** e passa por `execute()` (`game/commands/`), reaproveitando as validações do motor.
   Tudo ou nada: se uma ação falha, nada é aplicado. O modelo nunca rola dados nem decide dano.
3. **Ids são slugs validados**, então uma proposta não consegue injetar outro comando nem escapar do formato.
   Qualquer texto do modelo que vire argumento passa por validação antes de montar a linha de comando.
4. **Saída do LLM é lenienete na leitura, estrita na aplicação**: modelos de proposta usam `extra="ignore"`;
   o que chega ao motor é validado de novo por modelos estritos.
5. **A prosa do LLM é só exibição** e nunca volta ao estado. Se o modelo falhar, cai na gramática e avisa.
6. **Nunca executar código vindo de dado**: sem `eval`, `exec`, `compile`, `pickle`, `yaml.load`, `subprocess`
   com entrada externa, import dinâmico por nome externo. Regras do jogo são dados interpretados.
7. **Todo JSON externo** (campanha, partida, regras, resposta do LLM) entra por modelo Pydantic.
8. **Segredos** (`DEVANEIO_LLM_API_KEY`) só por variável de ambiente; nunca em log (nem no erro devolvido pelo servidor de LLM), mensagem de erro, partida,
   campanha, fixture, commit ou saída do CLI. A chave só viaja no cabeçalho da requisição.
9. **Rede**: só `http(s)` com host, validado em `LlmConfig` antes de qualquer requisição. Chamadas
   `urllib` levam `# noqa: S310` com essa justificativa, e **só** lá. Timeout sempre definido.
10. **Caminhos de arquivo vindos de dado não são confiáveis.** `SaveFile.campaign_path` é relativo ao arquivo da
    partida. No CLI local, `load_game` o resolve sem restringir `..` (um arquivo adulterado pode apontar para
    outro JSON local, e a mensagem de validação pode citar trechos dele): risco baixo e aceito. O servidor não
    lê arquivo de partida: guarda o caminho **relativo à pasta de campanhas** no banco e o revalida a cada
    abertura (`Catalog.inside`: nunca absoluto, nunca fora da pasta); a importação recusa o que sai dela.
    `save_game` escreve de forma atômica (temporário na mesma pasta + `os.replace`).
11. **Privacidade**: com LLM ligado, o contexto da partida (inclusive segredos de NPCs presentes) vai ao servidor
    configurado, e o CLI avisa na abertura. Não aumentar o contexto enviado sem atualizar esse aviso e `docs/llm.md`.
    Na mesa em grupo, o LLM é o do processo do servidor (ambiente de quem o roda) e `TableView.llm.notice` diz a
    todos os jogadores para onde o texto e o estado vão; a chave nunca entra em requisição, resposta ou arquivo. Na
    mesa os segredos dos NPCs **não** vão ao LLM por padrão (a fala dele chega a todos); `--segredos-no-llm` os envia e
    o aviso (`LlmView.secrets`) muda. No CLI solo continuam indo. O copiloto do anfitrião (item 22) recebe a
    campanha inteira de qualquer forma, e o aviso também diz isso.

## Servidor da mesa (`server/`) e o resto: o detalhe de cada item está em [`docs/seguranca-servidor.md`](../../docs/seguranca-servidor.md)

Cada linha traz o que não pode quebrar; o porquê, os limites e os riscos aceitos pelo dono ficam no doc, com o mesmo número.

12. **Campanha só por id do catálogo** (`Catalog`); o id da mesa na URL segue `^[a-f0-9]{16}$` e o caminho resolvido fica dentro da pasta de dados antes de qualquer `open`. [Detalhe](../../docs/seguranca-servidor.md#item-12).
13. **Tokens e convite**: `secrets.token_urlsafe`, só hash sha256 no arquivo, `hmac.compare_digest`; o token em claro sai uma vez. O log registra método, rota e status, nunca cabeçalho, corpo nem query, e escapa o não imprimível. Revogar é do dono (`devaneio mesa`). [Detalhe](../../docs/seguranca-servidor.md#item-13).
14. **HTTP (FastAPI sobre uvicorn, com os limites em `server/http/`)**: corpo até 64 KiB (`413`), `Content-Length` obrigatório, só `application/json` (`415`, também a defesa contra CSRF sem token), `Cache-Control: no-store`, bind em `127.0.0.1` por padrão; corpo não lido fecha a conexão (senão vira o pedido seguinte); cabeçalho, corpo e leitura da resposta com prazo; `X-Forwarded-*` nunca pelo uvicorn (`proxy_headers=False`); corpo com prazo total e teto por origem. [Detalhe](../../docs/seguranca-servidor.md#item-14).
15. **Só `CommandError` e `ApiFailure` têm mensagem exposta**; partida ilegível vira `500 {"code": "internal"}` com traceback só no stderr. Segredos de NPC só para o anfitrião; `LlmConfig` nunca traz usuário e senha da URL. [Detalhe](../../docs/seguranca-servidor.md#item-15).
16. **Convite e visão por papel**: mesa inexistente e convite errado respondem igual (401); jogador só vê `PlayerStateView` e `CampaignView` (sem `rng_*`, `events.data`, `facts`); campo novo de `GameState` não chega ao jogador sem entrar de propósito nas visões. Nomes passam por NFKC e recusam controle e invisíveis. [Detalhe](../../docs/seguranca-servidor.md#item-16).
17. **Comandos da mesa**: quem age é política do servidor (`server/policy.py`): ele sempre injeta o `id:` do personagem, recusa o de outro (403) e confere a linha remontada. Eventos sobre NPC que o grupo não via ficam fora do log e do prompt do LLM; o cliente só vê `EventView.outcome`, nunca rolagem, total nem `data`. [Detalhe](../../docs/seguranca-servidor.md#item-17).
18. **Long-poll**: `wait` de 0 a 30 (`400` fora disso), no máximo 16 esperas por mesa, autenticação e 404 antes de esperar, vaga devolvida num `finally`. [Detalhe](../../docs/seguranca-servidor.md#item-18).
19. **Texto livre (`POST .../say`)**: a chave só existe no ambiente do servidor; cada linha proposta passa por `authorize_proposal` antes do `execute`; o ator é fixado pelo servidor; a prosa do LLM fica em memória e passa por `clean_text`; falha do LLM é `502` genérico; há intervalo mínimo por jogador (`429`) e um `say` por vez por mesa. [Detalhe](../../docs/seguranca-servidor.md#item-19).
20. **Limites aceitos (mesa entre amigos, LAN)**: sem limite de tentativas de convite (por isso 96 bits), sem teto de conexões simultâneas, `max_tables` sem lock global. Não os trate como bug sem falar com o dono. [Detalhe](../../docs/seguranca-servidor.md#item-20).
21. **Sistema de regras e pacote de narração do autor são dado não confiável** (`game/content.py`): id é slug, arquivo só em `sistemas/` ou `narracoes/` ao lado da campanha (symlink para fora é recusado), tamanho limitado na leitura (256 KiB), JSON por modelo Pydantic estrito, `extends` de um nível só, ciclos e expansão limitados, erro em português sem caminho absoluto. [Detalhe](../../docs/seguranca-servidor.md#item-21).
22. **O copiloto é do anfitrião e só lê** (`server/copilot.py`, `llm/copilot.py`): rota só para `role == "host"`, contexto com segredos por decisão do dono (o `LLM_NOTICE` avisa), e nada do que ele devolve chega a outro jogador, vira `Event`, é gravado ou logado; não usa `execute` nem `Proposal`. Uma chamada por vez por mesa, intervalo mínimo, teto de contexto, resposta por `clean_multiline`. [Detalhe](../../docs/seguranca-servidor.md#item-22).
23. **Estáticos e cabeçalhos** (`server/static.py`): só com `--web DIR`, a API vem antes, caminho confinado à pasta (sem `..`, oculto, diretório nem symlink para fora; o alvo do symlink passa pelos mesmos filtros), MIME por lista fechada, só `GET`/`HEAD`, CSP, `no-referrer`, `X-Frame-Options: DENY` e `nosniff` em toda resposta estática (o JSON da API leva `nosniff`). [Detalhe](../../docs/seguranca-servidor.md#item-23).
24. **O front trata todo texto como não confiável**: exibição só por interpolação, nunca `innerHTML` nem `bypassSecurityTrust*`; o token do convidado fica no `localStorage` e só viaja em `Authorization`, nunca em URL; o da conta vive só em cookie `HttpOnly` (item 26). [Detalhe](../../docs/seguranca-servidor.md#item-24).
25. **O editor de campanhas escreve arquivo sem login, então a defesa é o lugar, conferida por pedido**: só atende a própria máquina (loopback, sem cabeçalho de proxy, `Host` local, `Origin` do próprio servidor nos `POST`/`PUT`; senão `404` ou `403`). **Proxy local não é coberto: quem expõe o servidor por proxy ou túnel sobe com `--sem-editor`.** O id é slug, a escrita é atômica, campanha com mesa não é sobrescrita; `/docs` segue a mesma regra de lugar. [Detalhe](../../docs/seguranca-servidor.md#item-25).
26. **Contas: conexão segura, cookie e CSRF**: toda rota de conta exige conexão segura decidida pelo servidor (`secure_connection.py`), senão `403 https_required`; sessão opaca de 256 bits guardada em sha256, em cookie `HttpOnly` e `SameSite=Strict`; pedido que muda algo exige `X-Devaneio: 1` e `Origin` do servidor; senha com `scrypt`, limite de falhas por (usuário, origem) e sem enumeração. [Detalhe](../../docs/seguranca-servidor.md#item-26).

## Checklist ao mexer em `llm/`, `game/`, `cli/` ou carga de arquivos

- O que o modelo pode fazer mudou? Atualize a allow-list _e_ o teste que a prova.
- Há caminho novo de texto externo até o motor, o shell, um arquivo ou um log?
- Há segredo que possa aparecer em exceção, `repr` ou mensagem de erro?
- O teste usa o servidor falso, não rede real?
