# Segurança do servidor: o detalhe dos itens 12 a 26

Texto de referência da [rule 05](../.agents/rules/05-seguranca-llm.md). A regra guarda, em uma linha por item, o que
não pode quebrar; aqui mora o detalhe completo: o porquê, os limites e os **riscos aceitos pelo dono**. Os números são
os mesmos da regra e o código cita "rule 05, item N". Mudou o comportamento descrito num item? Atualize o item aqui, a
linha na regra e o teste que o prova.

## Servidor da mesa (`server/`)

### Item 12

**Campanha só por id do catálogo** (`Catalog`, pasta configurada na subida); o id da mesa vindo da URL é
validado pelo formato que o próprio servidor gera (`^[a-f0-9]{16}$`) e o caminho resolvido precisa ficar
dentro da pasta de dados antes de qualquer `open`. `load_game` recebe `campaign_root=`.

### Item 13

**Tokens e convite**: `secrets.token_urlsafe` (32 e 12 bytes), só hash sha256 no arquivo, comparação com
`hmac.compare_digest` percorrendo todos os jogadores; o token em claro é devolvido uma vez, na criação.
`log_request` registra método, rota e status: nunca cabeçalho, corpo nem query string; o que não é imprimível
no método e no caminho sai escapado (`\x1b`), para quem chama não escrever no terminal de quem lê o log.
**Revogar o que vazou** é do dono, pelo terminal e com o servidor parado (`devaneio mesa trocar-convite <mesa>` e
`devaneio mesa tirar <mesa> <assento>`): o assento tirado perde o token ou a conta e os personagens, não conta
mais como lugar ocupado, e o id dele não se reaproveita (os sussurros são por ele). O assento do anfitrião não se
tira. O anfitrião não faz isso pelo app.

### Item 14

**HTTP em FastAPI sobre uvicorn** (`server/http/`). As bibliotecas interpretam o protocolo; os limites abaixo são nossos,
porque elas não os trazem: corpo até 64 KiB (`413` antes de ler), `Content-Length` obrigatório (`411`),
`Transfer-Encoding` recusado, só `application/json` (`415`; é também a defesa contra CSRF nas rotas sem
token), timeout de socket, `Cache-Control: no-store`, bind `127.0.0.1` por padrão com aviso em `0.0.0.0`.
O corpo inteiro tem 20 s para chegar (`408`) e cada origem (o último `X-Forwarded-For`) tem no máximo 16 corpos
sendo lidos ao mesmo tempo (`429`): quem manda a conta-gotas não ocupa todas as conexões.
**Corpo que o servidor não leu fecha a conexão**, em qualquer método e status (e também cabeçalho malformado):
numa conexão reaproveitada, esses bytes seriam o pedido seguinte, sem os cabeçalhos do proxy (passando por "desta
máquina", item 25) e com a resposta caindo no pedido de outra pessoa (request smuggling). A checagem é uma só, na
escrita da resposta (`perimeter.py`); os testes estão em `test_server_unread_body.py`.
**Um passo antes do FastAPI**: ele lê o corpo antes de qualquer dependência, então quem pode mandar corpo é conferido em
`body.guarded_route`, e um anônimo é recusado sem o corpo ser lido. O corpo é validado ali também, numa thread: no laço de
eventos, um corpo cheio de erros atrasaria todos os outros pedidos. A resposta lista no máximo 10 problemas.
**Prazos da conexão** (`serving.py`): 15 s para o cabeçalho inteiro chegar, 15 s para o cliente ler o que falta da resposta
(qualquer sobra conta, por isso o limite do buffer de escrita é 0) e 15 s de conexão parada. Isso estende o `H11Protocol`,
classe interna do uvicorn: a versão menor é fixa e, ao atualizar, rode `test_server_http_guards.py`.
**O uvicorn não lê `X-Forwarded-*`** (`proxy_headers=False`): ligado, ele trocaria o endereço TCP pelo que o cliente
escreveu, e a guarda "desta máquina" (item 25) cairia. A telemetria do FastAPI fica desligada.

### Item 15

**Só `CommandError` e `ApiFailure` têm mensagem exposta.** Partida ilegível (`GameError`, `ValidationError`,
`OSError`) vira `500 {"code": "internal"}` com traceback só no stderr: a mensagem original cita caminhos e
trechos do arquivo. Segredos de NPC em `GET .../campaign` só para o anfitrião. `LlmConfig.host` e
`description` nunca trazem usuário e senha da URL.

### Item 16

**Convite e visão por papel**: no `POST .../players` e no `POST .../preview` (que só devolve o título da campanha a
quem tem o convite), mesa inexistente e convite errado respondem igual (401). O limite de 8 jogadores só vale
depois do convite, e a prévia nem o consulta. O `GET .../{id}` sem token ainda revela se a mesa existe: aceito,
o id tem 64 bits. Quem não é anfitrião só vê o que o `olhar` do CLI mostra: `TableView.state` é
`PlayerStateView` (sem `rng_seed`/`rng_draws`, que tornam o próximo sorteio previsível, sem `events` com `data`,
sem `facts`, NPCs só do local e só como `NpcView`) e `GET .../campaign` é `CampaignView`. Campo novo em
`GameState` ou `Campaign` não chega ao jogador até entrar de propósito nas visões;
`tests/test_server_models.py` falha se `GameState` ganhar campo sem essa decisão. Nomes de jogador passam por
NFKC e recusam controle, invisíveis e separadores de linha (impersonação, ANSI, bidi).

### Item 17

**Comandos da mesa**: quem age é política do servidor (`server/policy.py`), nunca o motor: o servidor
**sempre** injeta o prefixo `id:` do personagem do jogador antes de chamar `execute` (sem prefixo o motor age
pelo único personagem da partida, de quem for), recusa prefixo de personagem alheio (403) e confere que a linha
remontada diz o mesmo comando. Os conjuntos de papéis particionam `game.COMMANDS` (um teste falha se um comando
novo ficar sem papel). `marcos` é do anfitrião (lista marcos pendentes). Linhas de comando passam por NFKC e
recusam controle e invisíveis, porque nomes de personagem entre aspas chegam à tela dos outros. A proposta do
LLM para um jogador (etapa 4) passa pela mesma política antes de `execute`. `atacar` de jogador comum contra NPC
de outro local responde como alvo inexistente (senão o ataque revela nome e hp e fere quem o `olhar` não mostra).
`entrar` limita argumentos (30) e o tamanho de cada um (40).
**Recusas iguais**: NPC fora de vista, assunto fechado e local desconhecido no `usar` têm a mesma recusa (status, código e
texto) do que não existe. A fase, a
revisão e o turno são conferidos antes do alvo (`check_words` roda depois de `check_turn`), e o assunto fechado de um NPC
responde como o que não existe, também com o NPC hostil ou com a ação já gasta. Os testes estão em
`test_server_uniform_refusals.py`. Limites conhecidos: `entrar` recusa um id em uso sem dizer de quem é, mas quem compara com
os personagens da mesa ainda deduz que é de um NPC (um id não pode servir aos dois). Um assunto já aberto que só o
mestre de IA conversa ainda se distingue no `falar`, e o `ir`, no caso descrito abaixo.
**Log filtrado**: o jogador comum não vê eventos sobre NPC que o grupo não via quando eles aconteceram (o `text`
cita nome e hp: `ferir sacerdote` do anfitrião). NPC sem local não está à vista de ninguém. `server/turns.hidden_events`
reproduz os `move` para saber onde o grupo estava em cada evento, a partir de onde o próprio log diz que ele começou (não
do local inicial da campanha, que o autor pode mudar com a mesa aberta), então o que é escondido continua escondido depois que o grupo chega ao NPC e `since`
nunca perde evento visível; `EventView.index` mantém o índice original (a lista tem buracos) e `revision` conta todos
os eventos. O anúncio de uma ação própria do anfitrião (`action_used` sem `actor_id`) também é só dele, porque cita o
nome da ação e o do alvo; o grupo vê o que ela fez. O comando `log` é do anfitrião; o jogador lê `GET .../events`. A narração compartilhada do LLM e o
prompt de proposta (`hide_events`) só recebem eventos que os jogadores veem, porque a fala do modelo vai a todos.
Campo novo em `Event.data` que cite NPC precisa entrar em `PARTICIPANT_KEYS` (um teste percorre eventos reais do
motor e falha se um id de NPC aparecer sob outra chave). O motor grava em `data["npc_locations"]` onde estava
cada NPC do evento, então o filtro não depende de o NPC continuar lá (evento antigo sem o campo usa o local
atual); `npc_ids_at` é o critério único do `olhar` e das visões. Um
marco que conclui por `npc_down` ou `npc_hostile` de NPC escondido revelaria a queda ou a hostilidade dele pelo título: autor de campanha não deve
ativar esse marco com o grupo longe. Risco aceito da mesma classe (dono, 2026-11-25): uma regra disparada por
evento que o grupo não viu, com efeito que todos veem, revela que algo aconteceu longe (pode ser de propósito, "um
grito ao longe"); o texto da resposta e o log continuam escondendo o evento em si. O filtro custa cerca de 2 ms para
1.500 eventos.
**O que o cliente vê de `data`**: só o `EventView.outcome`, derivado por `server/turns.outcome_of` (grau do teste
ou ataque, `damage`/`incapacitated`, `heal`), nunca rolagem, total ou margem. Com `outcome`, `text_of` tira do
`text` o desfecho do fim da linha (", sucesso", ", fora de combate"), que o selo já diz. Campo novo no
`EventView` é decisão de segurança: o `data` continua fora. Os testes estão em `test_server_outcome.py`.
`EventView.fallen` (`server/turns.fallen_of`) diz quem caiu num dano que derrubou o alvo (personagem ou NPC e a marca de caveira do NPC, `Npc.death_mark`); só vai em evento que o papel já vê, então não revela NPC escondido. Os testes estão em `test_server_fallen.py`.
Mensagens do motor em 422 ainda confirmam ids de locais (`ir xyz`). O anfitrião pode gastar a ação de um
jogador agindo por ele (`bia: testar ...`). Descrições de marco aparecem na prosa quando o marco começa:
autor de campanha não deve pôr spoiler nelas.

### Item 18

**Long-poll**: `wait` é inteiro de 0 a 30 (`400` fora disso); a espera usa uma `Condition` sobre o lock da mesa
(soltá-lo enquanto espera é o que deixa os comandos passarem), só uma gravação acorda quem espera, e cada mesa
aceita no máximo `MAX_WAITERS` (16) esperas: acima disso responde de imediato. Autenticação e 404 valem antes de
esperar, e a vaga é devolvida num `finally`. A versão da mesa é lida antes de carregar a visão, para uma gravação
no meio não ser dormida. Risco aceito: um jogador autenticado pode ocupar as 16 vagas da própria mesa (os outros
degradam para polling). O teto geral é o de conexões simultâneas (`--max-conexoes`); conexões ociosas caem em
15 s. Cada espera ocupa uma thread, e o grupo de threads é o dobro do teto de conexões. Quando o cliente sai ou o servidor
encerra, a espera termina na hora (`http/waits.py`): senão a thread seguiria presa sem contar no teto.

### Item 19

**Texto livre na mesa (`POST .../say`)**: a chave existe só no ambiente do servidor e nunca sai em resposta,
log ou arquivo; o texto do jogador nunca é registrado e passa pelas regras de caracteres da linha (NFKC, sem
controle nem invisíveis). Cada linha que o LLM propõe passa por `authorize_proposal` (mesmo `authorize` do
jogador, com a sessão já avançada pelas ações anteriores) **antes** do `execute`, como feedback ao modelo; só
ações de jogo (`testar`, `atacar`, `ir`, e `descansar` para o anfitrião) existem como proposta. O ator é fixado
pelo servidor (`run_freeform(actor=)`), nunca pelo prefixo do texto. A chamada ao LLM roda fora do lock da mesa,
com uma chamada por vez por mesa, e a gravação confere que revisão e mesa não mudaram. A prosa do LLM é só
exibição: fica em memória, nunca no arquivo. Falha do servidor de LLM vira 502 genérico (o detalhe vai ao
stderr do operador, não ao jogador). Com `--segredos-no-llm` o LLM recebe os segredos dos NPCs presentes (o aviso diz) e
a `fala` que ele devolve pode repeti-los a todos: risco que o anfitrião aceita ao ligar a flag.
A fala e a prosa do LLM (`Proposal.say`, `clean_narration`) passam por `llm/text.clean_text` (sem controle,
formatação, bidi nem invisíveis; qualquer espaço vira um espaço): chegam à tela de outros jogadores.
O custo do LLM do anfitrião é limitado por um intervalo mínimo por jogador entre textos livres (`429`, 5 s por
padrão, `--intervalo-say`; conta mesmo com proposta vazia ou falha do LLM, e não conta recusa da mesa antes do
LLM) e por um `say` por vez por mesa. O dono do servidor também fixa um teto diário de pedidos ao mestre, somando os três tipos
(`--teto-llm-dia`, `429 llm_budget_exhausted`; só ele decide, porque a chave e a cota são dele, e o contador zera ao reiniciar) e um teto de
conexões simultâneas (`--max-conexoes`, 128 por padrão, `503`) e, ao cadastro, um teto de contas (`--max-contas`, 100 por padrão). A narração fica em memória no primeiro evento visível do lote; a fala vai ao mural
em memória (`EventsView.talk`, 50 por mesa) para todos, com ou sem evento novo, e acorda o long-poll. Riscos aceitos: um jogador pode segurar o único
slot de `say` por até ~3 min (timeout × 2 tentativas + narração), e uma tentativa perdida por `409 stale_revision`
também custa chamadas ao LLM.

A narração em streaming sai pelo mesmo `GET .../events` (`draft`, `draft_seq`), só em frases completas, cada uma por
`clean_text`, com o mesmo teto e a mesma recusa de formato de dados da narração inteira, conferidos antes de cada
entrega; fica em memória e cobre os mesmos eventos visíveis a todos. O cliente LLM limita o total de texto, a linha e o prazo total do stream
(duas vezes o `DEVANEIO_LLM_TIMEOUT`, que sozinho vale por leitura). A resposta sem streaming tem o mesmo prazo e
teto de 2 MiB, e o começo do corpo de um erro vai ao log sem a chave e sem caracteres de controle (um gateway pode
devolver o cabeçalho que recebeu).

A prosa em pedaços sai antes da gravação, por isso um lote que rolou dado não vem em pedaços: se a mesa mudasse nesse
meio tempo, o teste seria rolado de novo, e o que foi lido não valeria. Nos demais lotes, o texto já lido é descartado.

### Item 20

**Limites conhecidos e aceitos (mesa entre amigos, LAN)**: um token errado custa uma carga da partida (os
hashes vivem no arquivo). O teto de mesas ativas (`--max-mesas`) é conferido na própria transação que grava; uma
conta hospeda até `--max-mesas-por-conta` não encerradas, e das encerradas só as 5 mais novas seguem ativas (as
outras são arquivadas quando ela cria outra, para criar e encerrar não esgotar o servidor. Arquivada, a mesa some
também para os convidados, que não releem o desfecho nem guardam o personagem dela; e o banco continua crescendo,
aceito). Não há limite de tentativas no
convite: por isso ele tem 96 bits (`token_urlsafe(12)`). Uma tentativa errada de convite custa uma carga da
partida sob o lock da mesa, e vale para `POST .../players` e para `POST .../preview` (a prévia é um segundo canal
de tentativas, com o mesmo custo e a mesma proteção; o app só a chama uma vez, ao abrir o link).

## Copiloto do anfitrião (`server/copilot.py`, `llm/copilot.py`)

### Item 22

**O copiloto é do anfitrião e só lê.** A rota exige `role == "host"` (403 para os outros) e o LLM configurado
da mesa. O contexto enviado é a campanha inteira, segredos, fatos ocultos e `private_notes` inclusive, **mesmo
sem `--segredos-no-llm`**: decisão do dono, porque a saída não vai aos jogadores; por isso `LLM_NOTICE` diz a
todos que o copiloto existe e o que ele recebe (item 11). Nada do que ele devolve pode chegar a outro jogador:
não passa por `Presentation` (mural, narração), não vira `Event`, não é gravado no arquivo da mesa nem em log, e
a pergunta também não é registrada. Ele não altera estado nem propõe comandos (não usa `execute`, `Proposal` nem
`authorize_proposal`). Uma chamada ao LLM por vez por mesa (vaga própria, `409 copilot_busy`) e intervalo mínimo
(`429 copilot_rate_limited`, que conta mesmo se o LLM falhar); falha do LLM é `502` genérico com o detalhe só no
stderr. O contexto tem teto (`MAX_CONTEXT_CHARS`): acima dele encolhe em etapas com um `aviso` ao modelo e, se ainda
não cabe, `422 context_too_large` antes de chamar o LLM. A resposta passa por `clean_multiline` (sem controle, ANSI, bidi nem invisíveis; até 2000 caracteres)
porque chega à tela do anfitrião. Qualquer saída do copiloto que passe a ir a jogadores quebra este item e
exige trocar o contexto para o recorte público (`build_context` com `include_private=False`).

## Conteúdo do autor (`game/content.py`)

### Item 21

**Sistema de regras e pacote de narração do autor são dado não confiável.** O id vem da campanha e é um
slug (sem `..`); o arquivo fica só em `sistemas/` ou `narracoes/` ao lado da campanha, o caminho resolvido
precisa estar dentro dessa pasta (symlink para fora dela é recusado), o tamanho é limitado
(`MAX_CONTENT_BYTES`, 256 KiB) aplicado à leitura (lê no máximo o teto mais um byte), e o JSON entra por modelo Pydantic estrito. Pacote de narração é recusado na carga se tiver ciclo entre regras
ou se o pior caso de uma regra passar de `MAX_EXPANDED_CHARS` (2000), e o narrador conta as expansões
(`MAX_EXPANSIONS`) e cai no texto mecânico se estourar: gramática do autor não pode travar a mesa. `extends` é de um
nível só (sem cadeia, ciclo nem recursão) e é mesclagem de dados: nenhum código do arquivo roda. Todo erro (JSON
aninhado demais inclusive) vira `GameError` em português que cita o nome do arquivo e onde está o problema, nunca
o caminho absoluto nem os valores do arquivo; no servidor, partida ilegível
continua virando 500 genérico (item 15). Mudar o limite, a pasta ou a profundidade do `extends` exige atualizar
este item e o teste que o prova. O hash do conteúdo no `SaveFile` só avisa, nunca decide nada.

## Navegador e UI (`server/static.py` e o app em `frontend/app/`)

### Item 23

**Estáticos e cabeçalhos.** O servidor só serve arquivos com `--web DIR`, e a API sempre vem antes (rota de API
desconhecida continua 404 JSON). O caminho é decodificado uma vez e confinado à pasta: sem `..`, `%2e%2e`, NUL,
barra invertida, segmento oculto, diretório nem symlink para fora, e **o alvo de um symlink dentro da pasta
passa pelos mesmos filtros** de oculto e de extensão que o nome pedido; MIME por lista fechada (sem `.map`); só `GET` e `HEAD`. Toda
resposta estática leva CSP (`script-src 'self'`; `style-src` com `'unsafe-inline'` como risco aceito),
`Referrer-Policy: no-referrer`, `X-Frame-Options: DENY` e `nosniff`. Mudar a CSP exige atualizar `docs/desenho-ui.md`
e o teste que a prova.

### Item 24

**O front trata todo texto como não confiável.** O servidor sanitiza caracteres de controle em nomes, falas e
prosa, mas **não escapa marcação**: nome de jogador, fala do LLM, narração e texto de campanha são exibidos só por
interpolação (nunca `innerHTML` nem `bypassSecurityTrust*`; o lint que os barra é pré-condição do app e entra com
ele, antes de qualquer tela). O token do jogador (convidado) fica no
`localStorage` e só viaja em `Authorization`: nunca em URL (o código do convite vai no fragmento). É um risco
aceito (XSS leria o token), reduzido por CSP e pelo lint. O token da **conta** não: vive só em cookie `HttpOnly` (item 26). **Pré-condição do editor de campanhas:** validar o
cabeçalho `Host` e responder só em localhost, contra DNS rebinding.

### Item 25

**O editor de campanhas escreve arquivo sem login, então a defesa é o lugar, conferida por pedido.** Está sempre
ligado (`--sem-editor` desliga), mesmo com o servidor escutando na rede (`--host 0.0.0.0`), mas **só atende a própria
máquina**. Em `/editor/*` tudo precisa valer, e o que falha em quem nem devia saber do editor é `404`: servidor sem
`--sem-editor`, conexão vinda de loopback (`127.0.0.0/8`, `::1`, IPv4 mapeado; o endereço da própria rede não vale) e
nenhum cabeçalho de proxy ou túnel (`Forwarded`, `X-Forwarded-*`, `X-Real-IP`). Depois, `403` se o `Host` não for
`localhost`, `127.0.0.1` ou `[::1]` com a porta do servidor (contra DNS rebinding) ou, em `POST`/`PUT`, se o `Origin`
que vier não for o próprio servidor (contra CSRF). Com o editor ligado e o servidor escutando só em loopback (o
padrão), o `Host` local também vale em toda requisição; escutando na rede, só no editor, porque os jogadores entram
pelo `Host` da rede. Com `--sem-editor` (a imagem) o `Host` de fora passa, porque é o que o proxy repassa; o que
ainda exige `Host` local é o privilégio desta máquina: criar mesa e abrir conta sem convite.
**A guarda não cobre proxy local:** um proxy na mesma máquina (o `nginx` com `proxy_pass http://127.0.0.1:porta`,
por exemplo) reescreve o `Host` para o endereço local e, por padrão, não manda cabeçalho de encaminhamento: todo
pedido remoto passaria por local e alcançaria o editor. Quem expõe o servidor por proxy ou túnel sobe com
`--sem-editor`. WSL2,
contêiner e máquina virtual falham fechado (o editor some). O id da campanha é o único dado que vira nome de arquivo: slug (`^[a-z0-9][a-z0-9_-]*$`), sempre
`<pasta de campanhas>/<id>.json`, nunca caminho vindo da requisição; a escrita é atômica (arquivo temporário e
`os.replace`) e só acontece sem erro de validação. **Campanha com mesa não é sobrescrita** (as mesas releem o arquivo):
o editor cria ou copia. O corpo do editor tem teto próprio (512 KiB). `create` e `update` rodam sob um lock e `create` usa `os.link`, então
dois pedidos com o mesmo id não se sobrescrevem; **risco aceito:** uma mesa criada no instante entre a checagem de uso e
a troca do arquivo de uma campanha passa a reler o arquivo novo. Os
**rascunhos** (`/editor/drafts`) guardam no banco JSON **não validado**, com os segredos do autor: só saem pelas mesmas guardas,
nunca viram arquivo, catálogo, mesa nem contexto do LLM, e passam pela validação inteira ao finalizar. O id é aleatório, de 32 hexadecimais, gerado pela tela ou
aqui, o corpo tem o teto do editor, o guardado para em 1 MiB e há no máximo 50. O backup do banco os leva. Os valores de um
comando do banco nunca saem no erro (`hide_parameters`). **Risco aceito:** salvar confere a campanha inteira para contar os erros, e
um corpo feito para isso custa segundos, como já custava em `/editor/validate`; só a própria máquina o alcança. A prévia (`POST /editor/preview`) mostra ao autor o contexto do LLM **com** os segredos (`private_notes`, fatos
ocultos) por desenho, para ele conferir o que vazaria com `--segredos-no-llm`: por isso ela só existe sob as mesmas
guardas, não grava nada e o app a guarda só em memória. Os testes estão em `test_server_editor.py`.
A **referência da API** (`/docs`, com o `openapi.json` em `/docs/openapi.json`) segue a mesma regra de lugar: só a
própria máquina (`404` fora dela, `403` para `Host` de fora), mesmo sem editor, porque o documento lista as rotas do
anfitrião e do editor. Ela é o `scalar.js` de terceiros guardado em `server/apidocs/` (versão fixa, hash conferido por
teste, origem em `NOTICE.md`): o CSP só deixa a página falar com a própria origem, e `docs.js` desliga a telemetria, o
agente de IA e a barra de anúncios do Scalar. Atualizar o arquivo é decisão do dono. Os testes estão em `test_server_apidocs.py`.
Bloquear `/editor` no proxy pelo texto do caminho não substitui `--sem-editor`: o servidor decodifica o caminho antes de
casar a rota (`/%65ditor` vale `/editor`), e a guarda olha esse mesmo caminho.

### Item 26

**Contas: conexão segura, cookie e CSRF.** Toda rota de conta exige conexão segura, decidida pelo servidor (`secure_connection.py`):
o par TCP em loopback sem cabeçalhos de encaminhamento, ou, com `--proxy-https`, par em loopback e um único
`X-Forwarded-Proto: https`; qualquer outra coisa é `403 https_required`. Cabeçalho de proxy de quem não vem do
loopback, ou sem a opção, é ignorado (cliente de fora não o forja). A sessão é opaca, de 256 bits, guardada só em
sha256, uma por navegador, revogável; vai em cookie `HttpOnly`, `SameSite=Strict` (e `Secure` atrás de proxy) e só é
lida em conexão segura. Como o cookie é enviado sozinho, todo pedido que muda algo e o usa exige `X-Devaneio: 1` e,
se há `Origin`, o do próprio servidor com o esquema da conexão (`OPTIONS` já é `405`, sem CORS). Senha: `scrypt` com
parâmetros no hash, limite global de cálculos simultâneos e limite de falhas por (usuário, origem), nunca bloqueio da
conta toda, e com mais folga (20) por origem somando todos os usuários, para ninguém ocupar as duas vagas de cálculo
nem testar uma senha comum em muitas contas; usuário inexistente gasta o mesmo cálculo (sem enumeração). Código de recuperação de uso único,
guardado em hash; redefinição pelo dono só pela linha de comando com o servidor parado (não há rota). O `account_id`
não sai na exportação padrão e o backup passa a conter hashes de senha (arquivo `0600`). **Risco aceito:** com
`--proxy-https`, quem fala com o loopback da máquina é tratado como o proxy. Os testes estão em
`test_server_secure_connection.py`, `test_server_accounts*.py` e `test_server_seats.py`.
