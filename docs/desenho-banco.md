# O banco do servidor

**Status: aprovado em 2026-11-19; as três fatias estão implementadas: 1 (base do banco e configuração do LLM), 2 (mesas, partidas e tokens
no banco) e 3 (arquivar, histórico, exportar e backup).**

O servidor guarda o que a aplicação gera e muda em **SQLite**, pelo **SQLAlchemy 2.0**. O que o autor escreve
(campanhas, sistemas de regras, narrações) continua **JSON em arquivo**, e o CLI continua com o arquivo de partida.

## Decisões

- **SQLite** pela biblioteca padrão por baixo; **SQLAlchemy 2.0** como ORM (dependência de runtime nova, regra 5 do
  `AGENTS.md`). Justificativa: mapeamento tipado (`Mapped[...]`, mypy estrito), transações e pool de conexões entre as
  threads do servidor resolvidos pela biblioteca, o esquema declarado num lugar só e consultas que sobrevivem a uma
  troca de SGBD. O SQL continua por baixo: o ORM o gera.
- **Modelos do ORM são separados dos Pydantic do contrato**: o ORM guarda, o Pydantic valida; a conversão fica na borda
  do armazenamento, em `server/`. Nada de SQLModel.
- **Só o servidor conhece o banco**: um contrato do import-linter proíbe `sqlalchemy`, `alembic` e `sqlite3` em `game`,
  `engine`, `narration`, `llm`, `rules`, `schema`, `rng` e `cli`. O motor segue puro; o CLI segue em arquivo.
- **Estado da partida é JSON** numa coluna. Os eventos continuam **dentro** de `state.events`, a única fonte: nenhuma
  tabela `events` (duas fontes divergiriam). Reabrir só com medida: o JSON da partida passar de ~1 MB, a gravação inteira
  virar gargalo ou surgir consulta entre mesas. Nesse caso a tabela seria a única fonte (`(table_id, idx)`), o estado
  gravaria `events=[]` e o adaptador montaria o `GameState` juntando as linhas em ordem.
- **A chave do LLM não mora no banco.** Fica em `<dados>/llm.key` (`0600`), para cópia, backup e exportação do banco
  não levarem credencial. Endereço, modelo e tempo ficam na tabela `settings`.

## Premissa: um banco, um processo

O SQLite é usado por **uma única instância do servidor**; o arquivo não é compartilhado entre processos nem servidores.
Imposto por um `flock` não bloqueante em `<dados>/devaneio.lock` (Unix; no Windows fica só documentado). O CLI não usa o
banco, então rodá-lo ao lado não conflita.

## Concorrência

Cada pedido roda numa thread; o **lock por mesa em memória continua** (serializa ler-alterar-gravar da mesma
mesa, e a espera de long-poll segue na `Condition` em memória, sem conexão). O SQLite tem **um escritor por vez no arquivo
inteiro**: mesas diferentes não se bloqueiam no Python, mas se enfileiram no banco. O WAL deixa leitores e um escritor
andarem juntos; **não** cria vários escritores.

- Cada operação abre a **sua** `Session` (`Database.read` / `Database.write`), nunca guardada nem passada a outra thread.
- Escrita começa com `BEGIN IMMEDIATE`; com `BEGIN` adiado, ler e depois escrever com outro escritor no meio dá `SQLITE_BUSY`
  na hora, sem esperar o `busy_timeout`.
- `busy_timeout` de 5 s; `BUSY`/`LOCKED` tem até 3 novas tentativas (50, 100 e 200 ms) e vira `503 busy` com `Retry-After`.
  A unidade de trabalho só mexe no banco, sem rede nem LLM, e pode rodar de novo.
- Ordem fixa: primeiro o lock da mesa, depois a transação, nunca o inverso. A transação nunca abrange chamada ao LLM.
- `synchronous=NORMAL` com WAL: uma queda do sistema pode perder a última transação, nunca corrompe. Aceito para um jogo.
- Pool de 5 conexões (mais 10 de reserva), `pool_timeout` de 10 s: estourar vira `503`, não trava a thread.

## Segurança do arquivo

- Pasta de dados `0700` e banco `0600`, criados assim desde o primeiro instante; `-wal` e `-shm` herdam o modo do arquivo
  principal e a pasta fechada cobre o resto. Pasta ou arquivo nosso e aberto: fechado na subida, com aviso. De outro
  usuário: o servidor recusa subir.
- Banco de versão mais nova que o código, ou arquivo com tabelas que não são do Devaneio: recusa. Sem `llm.key` em
  banco restaurado: LLM desligado até configurar de novo.
- Windows: modos POSIX não valem; a proteção é a do perfil do usuário.
- **Se as permissões do sistema não bastarem** (máquina compartilhada, pasta de backup aberta, hospedagem): usar só a
  variável de ambiente ou um gerenciador de segredos externo. Alternativas rejeitadas por ora: chaveiro do SO (dependência
  `keyring`) e cifra com senha (pede a senha a cada subida). Reabrir a conta se o servidor for hospedado ou multiusuário.

## A chave e o endereço

- A chave só é enviada ao servidor para o qual foi guardada: **mudar o endereço para outro servidor** (esquema, nome ou
  porta) sem escrever a chave de novo é recusado (`422`); o dono escreve a chave outra vez ou a apaga antes. Mudar só o caminho
  ou o modelo mantém a chave.
- O cliente de LLM **não segue redirecionamento**: o `Authorization` iria junto para um destino que o dono não escolheu. Um 3xx
  vira erro comum ("HTTP 302").
- A chave é ASCII visível, sem espaços (vai num cabeçalho HTTP).
- **SSRF por desenho:** o "testar conexão" e o endereço guardado aceitam qualquer `http`/`https`, inclusive `localhost` e a
  rede interna (o Ollama local precisa disso). Só o dono, em `localhost`, aciona a rota, e a resposta é uma frase fixa; resta
  que "recusou", "não conectou" e "tempo esgotado" funcionam como um oráculo de varredura de portas para quem já controla a
  máquina. Risco aceito.
- `settings_store.save` grava o **banco primeiro e a chave depois**, e descarta o cache em `finally`: o erro esperado é o do banco
  (ocupado), e ele nunca deixa a chave trocada sem a URL.

## Migrações

Com o **Alembic**, um arquivo por versão em `server/migrations/versions/`, numerados (`v0011_...py`). O servidor aplica na
subida o que o banco ainda não tem. Cada migração roda **inteira numa transação `BEGIN IMMEDIATE`, junto com a versão
nova**: uma falha desfaz tudo e a próxima subida tenta de novo. Antes de migrar um banco com dados sai uma cópia consistente
`devaneio.db.pre-vN.bak` (`0600`).

**Para mudar o banco:**

1. Mude as classes em `server/orm.py`.
2. Rode `cd backend && .venv/bin/python -m devaneio.server.migrations "o que muda"`. Ele compara as classes com um banco
   temporário na última versão e escreve o rascunho.
3. **Leia e ajuste o rascunho.** O Alembic vê coluna renomeada como uma que some e outra que nasce (os dados se perdem) e não
   sabe preencher coluna nova obrigatória numa tabela com linhas. Um `DELETE` numa migração não apaga em cascata: apague
   também o que aponta para as linhas, ou ela é desfeita. Troque os comentários gerados por uma docstring que diga
   o que muda e formate com o `ruff`.
4. Teste com dados em `test_server_migrations.py`. O mesmo arquivo falha se as classes e o banco se afastarem.

Nunca edite uma migração já publicada, e não há volta (downgrade): para voltar, restaure a cópia com
`devaneio restaurar` ([`servidor-em-conteiner.md`](servidor-em-conteiner.md#tarefas-do-dono)).

**O que é nosso, e por quê:**

- **`PRAGMA user_version` continua gravado junto.** Um servidor antigo só conhece ele, e é assim que recusa um banco mais
  novo. Um banco de antes do Alembic é registrado na primeira migração que receber.
- **As chaves estrangeiras ficam desligadas durante a migração** (`Database.change_schema`). O SQLite muda uma coluna
  recriando a tabela, e apagar a antiga com as chaves ligadas apagaria em cascata, por exemplo, o chat das mesas. No fim, uma
  referência quebrada desfaz a migração.
- **A versão 11** só mudou a forma de declarar as chaves estrangeiras: o SQLAlchemy não lê o `ON DELETE CASCADE` escrito na
  coluna, e uma migração futura o perderia sem aviso. Declare-as sempre na tabela, como o Alembic já faz.

## Portabilidade

O SQLAlchemy facilita trocar de SGBD, mas **não garante** portabilidade: `BEGIN IMMEDIATE`, WAL, `PRAGMA`, o tratamento
de `BUSY` e o `flock` são do SQLite e ficam em `server/database.py`. Tipos genéricos e JSON como texto nos modelos. Sem
preparar Postgres antecipadamente.

## O que mudou onde (fatia 1)

`server/database.py` (arquivo, conexões, transações), `server/migrations/`, `server/orm.py`, `server/settings_store.py`
(configuração do LLM), `server/models/settings.py` e as rotas `/editor/settings/llm` ([`api-http.md`](api-http.md)); o
`TableService` consulta o LLM em uso a cada pedido, e `SayDesk` e `CopilotDesk` sempre existem.

## Mesas no banco (fatia 2)

A tabela `tables` guarda uma mesa por linha: `id`, `campaign_path` (relativo à pasta de campanhas, com índice), `state`
(o `GameState`, com os eventos dentro), `meta` (a `TableMeta`: jogadores, hashes de token e de convite, fase, tempo),
`content` (as impressões digitais de regras e narração, opcional), `created_at` e `updated_at`.

- **Sem tabela `players`.** O plano previa uma, para autenticar por hash sem carregar a partida; mas os jogadores já estão na
  `meta`, e uma cópia em tabela seria uma segunda fonte do mesmo dado. Autenticar continua carregando a mesa. Reabrir se a
  medida disser que isso pesa.
- **`Storage` por id.** `exists`, `read`, `create`, `save`, `delete`, `summaries`, `campaigns_in_use`, `count`, `table_ids`.
  Não há caminho de partida. `create` confere o limite de mesas e grava **na mesma transação**, então duas criações juntas não
  passam do limite. `save` é um `UPDATE` e dá `404` se a mesa foi apagada no meio: gravar não a traz de volta.
- **`TableRecords` (`server/records.py`)** liga o banco ao jogo: `load` monta a `Session` com `game.open_save`, e `save` e
  `create` usam `game.build_save`. O caminho da campanha vira relativo à pasta de campanhas na gravação e é revalidado
  (`Catalog.inside`: nunca absoluto, nunca fora da pasta) a cada abertura. Registro ilegível é erro interno, sem o dado.
- **`game/` continua sem banco.** `Session` não tem mais o arquivo como parte obrigatória (`save_path` é opcional e só o
  CLI o usa); `open_save` e `build_save` são puros, e `load_game`/`save_game` por arquivo são invólucros finos para o CLI.
- **Ordem fixa.** O lock da mesa continua por fora; cada leitura e cada gravação é uma transação curta por dentro. O `say`
  segue em três fases (lock, LLM sem lock, lock de novo conferindo a revisão), e nenhuma transação atravessa a chamada ao LLM.
- **Mesa ilegível trava a campanha dela.** `campaigns_in_use` lista o caminho de toda mesa, legível ou não: sem ler, não dá para
  saber que ninguém joga ali.
- **Importar (`devaneio importar`).** Lê os `<id>.json` de antes do banco (da pasta de dados, ou das fontes dadas), valida cada
  um como o servidor faria (`open_save`) e o grava com o mesmo id, tokens e convite e a data do arquivo como `updated_at`.
  Idempotente (pula o que já existe), não altera os originais e recusa com o motivo, sem copiar conteúdo, o que não é mesa
  (solo, JSON quebrado, nome que não é id), tem campanha fora da pasta ou não combina com a campanha e as regras.
  Ao subir, o servidor faz a mesma conta sem gravar (`import_saves(..., apply=False)`) e avisa o que entraria e **lista o que seria
  recusado, com o motivo**, para o aviso não pedir um `importar` que não resolve.

## Arquivar, histórico, exportar e backup (fatia 3)

- **Encerrar uma mesa é arquivá-la** (decisão do dono, 2026-11-19). A coluna `archived_at` (migração 3; nula = ativa) tira a mesa
  do jogo (404 para quem a usava), da lista, do limite de mesas e da trava da campanha, mas guarda o estado e o log. **Restaurar** traz
  a mesa de volta com os mesmos tokens e convite, se há vaga entre as ativas (conferida na mesma transação) e a partida ainda abre
  contra a campanha de hoje; senão ela segue arquivada, com `409`. **Apagar de vez** só vale para uma arquivada: o que some para sempre
  exige um segundo passo. O histórico (`GET .../log`) devolve o log de uma arquivada, só texto, para o dono da máquina.
- **`Storage` com escopo.** `exists`, `read`, `table_ids` e `summaries` aceitam `scope` (`active`, `archived` ou `any`) e o padrão é a
  ativa, então nada do jogo enxerga uma arquivada. `save` só grava em ativa; `delete` só apaga arquivada, por padrão; um id novo não
  repete o de uma arquivada; `campaigns_in_use` só olha as ativas.
- **`devaneio exportar <id>`** grava uma mesa (ativa ou arquivada) como arquivo de partida do CLI, em um arquivo novo `0600` que nunca
  sobrescreve. Por padrão **sem os hashes de token e de convite** (uma partida solo que o jogo no terminal abre); com `--com-mesa`
  leva a mesa inteira e o arquivo volta ao banco por `devaneio importar` (o nome `<id>.json` é como a mesa é reconhecida).
- **`devaneio backup <destino>`** usa a API de backup do SQLite: uma cópia consistente do banco inteiro (arquivadas incluídas), `0600`,
  sem a chave do LLM (que fica em `llm.key`, fora do banco). Recusa um destino que já existe, não cria banco onde não há e **não migra**:
  a cópia é fiel ao esquema que está lá. **Roda com o servidor de pé**: não pega o `flock`, porque a API de backup dá uma cópia
  consistente mesmo com gravações em andamento (inclui o que ainda está no WAL).
- **Backup automático** (`--backup-dir`, `server/auto_backup.py`): uma thread de fundo chama a mesma cópia ao subir e a cada hora
  confere se já passou o intervalo (`--backup-cada`, um dia); mantém as `--backup-guardar` (14) mais novas. A hora da última cópia vem do
  nome do arquivo, então reiniciar não repete a cópia. Desligado por padrão; a imagem do contêiner o liga em `/dados/backups`.
- `importar` e `exportar` pegam o mesmo `flock` do servidor e recusam rodar com ele de pé: um banco, um processo. Vivem em `server/cli_tools.py`; as pastas padrão, em `server/folders.py`.
