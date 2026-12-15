# Escopo: o que o dono já autorizou

O `AGENTS.md` manda tratar como **fora de escopo até o dono pedir** o que não estiver aqui. Hoje, fora de escopo:
**importação de anexos** (o dono ainda não a pediu).

Já autorizados pelo dono, cada um com o desenho em `docs/`:

- editor de campanhas: sempre ligado, mas só atende a própria máquina (localhost); [`desenho-editor.md`](desenho-editor.md);
- multiplayer: `server/`, mesa em grupo por HTTP;
- UI da mesa: SPA Angular em `frontend/app/`, construída em partes; [`desenho-ui.md`](desenho-ui.md);
- épico do autor no controle das regras (sistemas de regras, recursos e regras "quando... então...", tudo declarativo,
  em fatias); [`epico-editor.md`](epico-editor.md);
- Livro (consulta ao mundo para anfitrião e jogador, com a memória do que o grupo já viu e a crônica) e a primeira etapa
  dos inimigos; [`desenho-livro.md`](desenho-livro.md);
- ficha do personagem parametrizável (campos e kit definidos pelo autor, edição de inventário e texto pelo jogador);
  [`desenho-personagem.md`](desenho-personagem.md);
- diálogo com NPC (falas do autor, conversa livre com o LLM ou as duas, efeitos declarados pelas regras, memória do que
  foi dito); [`desenho-dialogo.md`](desenho-dialogo.md);
- cartão de desfecho da partida (resultado, resumo e próximos passos no lugar do aviso seco), sem mudar motor nem API;
  [`desenho-desfecho.md`](desenho-desfecho.md);
- contas de usuário (entrar de qualquer navegador, sessão em cookie, depois perfil, amigos e biblioteca de personagens),
  em fatias; [`desenho-contas.md`](desenho-contas.md).
