"""Texto da ajuda do CLI."""

from __future__ import annotations

HELP = """\
Comandos (prefixe com `id:` para escolher o personagem quando houver mais de um):
  olhar                                  onde o grupo está, saídas, quem está aqui
  entrar <id> "<nome>" [FOR=3 ...] [+item ...]  novo personagem; omitidos usam o padrão (se o sistema
                                         fixa um total de pontos, os atributos somam exatamente ele);
                                         +espada põe a espada no inventário
  ir <local>                             mover o grupo para um local conectado
  testar <habilidade> <dificuldade> [modificador] [alvo]
  atacar <arma> <alvo> [modificador]     teste da habilidade da arma (precisa estar no inventário); acerto fere
  falar <npc> [<tópico>]                 conversa com um NPC daqui; sem tópico, lista os que ele aceita
  usar [<ação> [<alvo>]]                 ação própria do sistema ou da campanha; sem argumentos, lista as que existem
  ferir <alvo> <quantia> ["fonte"]       dano fixo (armadilha, queda...)
  curar <alvo> <quantia> ["fonte"]       cura fixa (poção, magia); levanta quem estava caído
  mudar <alvo> <RECURSO> <+N|-N>         soma ou subtrai num recurso (estresse, mana...), até o limite
  definir <alvo> <RECURSO> <N>           põe um recurso num valor dentro dos limites
  descansar                              recupera hp do grupo (sem hostis por perto) e gasta o turno
  ficha [id]                             atributos, hp, recursos e inventário
  marcos                                 marcos da trama e seus estados
  marco ativar|concluir|falhar <id>      mover um marco à mão (o diretor cuida dos gatilhos)
  fatos                                  fatos da campanha, revelados e ocultos
  revelar <id>                           tornar um fato público (o diretor revela os que têm gatilho)
  log [n]                                últimos eventos (padrão 10)
  fim                                    encerrar o turno já: o diretor age, NPCs hostis reagem
                                         (o turno também fecha sozinho quando todos agiram)
  ajuda                                  esta lista
  sair                                   fechar (a partida já está salva)"""
