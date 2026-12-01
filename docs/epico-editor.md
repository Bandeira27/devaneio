# Épico: o autor no controle da campanha

**Estado: proposto em 2026-11-20; fatia 0 concluída em 2026-11-20, fatias 1 (recursos), 2 (expressões), 3 (condições) e 4 (regras) em 2026-11-23; fatia 5 (frases) em 2026-11-26; 6a (recursos na tela), 6b (regras na tela) e 6c (grupos de condições) em 2026-11-30; 6d (navegação) em 2026-12-01.** O desenho técnico está em
[`desenho-linguagem.md`](desenho-linguagem.md); este texto diz o que entregar, em que ordem e quando está pronto.

## Objetivo

Hoje o editor deixa o autor criar locais, NPCs, facções, marcos e fatos, mas as regras do jogo só se mudam editando JSON, e o
motor só conhece hp como recurso. A meta é que o autor tenha **controle total da campanha** sem escrever código nem JSON:
criar um atributo ou um recurso novo, dizer como ele reage ao mundo ("ao entrar na caverna, +1 de estresse; ao chegar a
10, perde a ação") e ver o resultado antes de jogar. A tela precisa ser **intuitiva para quem não é técnico**; a divisão
atual por barra lateral é uma hipótese a rever, não uma decisão.

## Como saberemos que deu certo

- Um autor leigo cria um recurso novo e uma regra que o usa, só pela tela, e a mesa joga com ele.
- Nenhuma regra do autor trava o servidor nem vaza segredo a quem não deve ver.
- O mesmo arquivo continua sendo a fonte única: editar por formulário ou por texto dá o mesmo resultado.
- Campanhas e sistemas que existem hoje abrem sem mudança.

## Escopo

**Dentro:** recursos, expressões maiores, condições combináveis, regras "quando... então...", frases em português geradas
das regras, e a tela do editor por blocos com navegação revista. Tudo declarativo, em dados (decisão 1 do
[rumo](rumo-extensibilidade.md)).

**Fora:** script livre ou qualquer linguagem de programação, laços e funções do autor, o LLM escrevendo regras, importar
anexos, edição colaborativa.

**Autorização:** o dono pediu este épico em 2026-11-20. Ele inclui "editar sistemas de regras", que o
[desenho do editor](desenho-editor.md) deixava em "Fora do editor"; desde a fatia 0 o desenho do editor e a regra 9 do
`AGENTS.md` registram a autorização.

## Fatias

Cada uma é útil sozinha e termina com `scripts/check` verde. A ordem importa: a tela nova só faz sentido depois de saber
o que se edita.

0. **Chão firme** (antes de tudo): teste curto de geração TypeScript com `$ref` recursivo (a fatia 3 depende dele), e o
   `architecture-guardian` relê o desenho na hora de começar. Se o teste falhar, o desenho das condições muda.
1. **Recursos.** Recurso com mínimo, máximo e padrão, em personagem e NPC; `change_resource` e `set_resource` por comando
   do anfitrião; uso em fórmulas; visibilidade por papel. Inclui `extends`, a colisão de nomes com atributos e o
   `iter_formulas`. Já dá estresse.
2. **Expressões maiores:** divisão inteira, `min`/`max`/`clamp`, `if`, comparações; dado proibido em condição.
3. **Condições combináveis:** `any`/`all`/`not`, comparadores de recurso, recursão nas varreduras de conferência e de
   autoria. A união `RuleCondition` (com `who: actor`) passou para a fatia 4, junto com o modelo de regra que a usa
   (decisão do dono, 2026-11-23).
4. **Regras** `on`/`when`/`do`, com a união `RuleCondition`: o interpretador (`rule_runner.py`), a ordem de avaliação, a análise de ciclos com tratativa
   obrigatória no editor (`cycle_ack`), a trava de segurança do motor e o evento `rule_limit`. É o grosso do trabalho.
5. **Frases:** a função que transforma uma regra em português, usada pelo editor, pela prévia e pelo copiloto.
6. **Editor por blocos e navegação nova.** A tela que monta regras por escolhas guiadas e a revisão da barra lateral, com
   protótipo e conversa antes de construir. Segue as regras 11 e 12 (design system e movimento). Depois do protótipo
   (2026-11-30), o dono a dividiu em quatro, cada uma com protótipo e resumo próprios, editando só o que é da campanha
   (o sistema continua no arquivo):
   - **6a Recursos** (concluída em 2026-11-30): a seção de recursos e o valor inicial na ficha do NPC; o nome nas
     fórmulas acompanha o nome e, trocado à mão, leva junto regras, condições e fórmulas.
   - **6b Regras** (concluída em 2026-11-30): a regra montada como frase com lacunas ("Quando [o grupo for para ▾]
     [Caverna ▾], …"), cada lacuna só com as escolhas que valem ali, e a confirmação de ciclo na própria tela. A frase
     e os ciclos vêm do servidor na conferência; a regra se edita direto na campanha.
   - **6c Combinações** (concluída em 2026-11-30): grupos "ao menos uma / todas / nenhuma / nem todas" no "se" das regras
     e nas condições de marcos e fatos, que passaram a usar o mesmo editor por lacunas; até dois níveis na tela.
   - **6d Navegação** (concluída em 2026-12-01): o menu agrupado (Campanha, Roteiro, Mundo, História, Mecânica) e, no
     celular, uma barra presa com a parte atual que abre uma folha com os grupos. O Roteiro ocupa a largura ao lado do
     menu, com teto de `--dv-measure-studio` (notas, avisos e campos de texto na medida de leitura); o quadro tem essa
     largura em toda a campanha, para o menu não mudar de lugar (visão geral e mesas ficam na medida de leitura). Trocar
     de seção leva só o conteúdo ao começo dele, nunca o menu (decisões do dono nos protótipos).

   Com a 6d, todas as fatias estão feitas. Fecha o épico um teste de uso com alguém de fora (ver Riscos).

Cada fatia que muda modelo regenera `contract/` e os tipos TS (skill `change-contract`). As que mudam comportamento passam
por `test-engineer`; as que tocam a fronteira do LLM ou a visibilidade, por `security-reviewer`.

## Riscos e o que vigiar

- **Poder demais:** cada construção nova é conhecida pelo LLM e pelo copiloto. Nada entra sem a frase em português que
  a descreve.
- **Vazamento:** recurso e regra com `visible_to` entram no filtro por papel; efeito que revela fato só age pelo motor.
- **Travar a mesa:** a análise de ciclos no editor e a trava do motor, juntas.
- **Complexidade para o autor leigo:** o editor oferece só o que vale em cada lugar; um teste de uso real com alguém de
  fora fecha a fatia 6.
- **Dois mecanismos de hp e recurso** (`damage`/`heal` e `change_resource`): custo aceito; unificar vira fatia própria se
  doer.

## Decisões em aberto

Nenhuma bloqueia. Medir, com a fatia 4 pronta, a trava do motor (proposta: 100 passos) e o teto de aninhamento. O formato
da navegação nova (substituir a barra lateral ou não) se decide na fatia 6, com protótipo.
