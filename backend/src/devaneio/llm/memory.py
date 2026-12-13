"""A memória da partida como o LLM a lê: as lembranças que cabem no teto, da mais urgente para a menos.

O ``Recap`` (``engine/recap.py``) diz o que o grupo viveu; aqui só se decide quanto disso cabe no
prompt. O corte é pela prioridade, não pela ordem de montagem: o que está em cena (o grupo agora
e a história com quem está aqui) é o último a sair, e saem antes os NPCs de outros locais e os
momentos de antes. Dentro de uma parte, saem primeiro as lembranças mais antigas.
"""

from __future__ import annotations

from devaneio.schema import Recap, RecapLine

# Da mais urgente para a menos: (campo do ``Recap``, nome da parte no prompt).
SECTIONS = (
    ("now", "agora"),
    ("here", "aqui"),
    ("beats", "marcos"),
    ("before", "antes"),
    ("elsewhere", "em_outros_locais"),
)
NOTICE_KEY = "aviso"


def fit_recap(recap: Recap, limit: int) -> dict[str, list[str]]:
    """As lembranças por parte, em até ``limit`` caracteres (o aviso do corte entra na conta).

    Partes vazias não aparecem. Se algo foi cortado, a chave ``aviso`` diz quantas lembranças não
    couberam; se nem o aviso cabe, ele também sai.
    """
    kept = {
        name: [_render(field == "now", line) for line in getattr(recap, field)]
        for field, name in SECTIONS
    }
    dropped = 0
    while _size(kept, dropped) > limit:
        victim = next((name for _, name in reversed(SECTIONS) if kept[name]), None)
        if victim is None:
            dropped = 0  # nem o aviso cabe
            break
        # O presente perde o fim (o local vem antes de quem está nele); o resto, o mais antigo.
        kept[victim].pop(-1 if victim == "agora" else 0)
        dropped += 1
    result = {name: lines for name, lines in kept.items() if lines}
    if dropped and result:
        result[NOTICE_KEY] = [_notice(dropped)]
    return result


def _render(present: bool, line: RecapLine) -> str:
    return line.text if present else f"turno {line.turn}: {line.text}"


def _notice(dropped: int) -> str:
    if dropped == 1:
        return "(mais 1 lembrança não coube)"
    return f"(mais {dropped} lembranças não couberam)"


def _size(kept: dict[str, list[str]], dropped: int) -> int:
    used = sum(len(line) for lines in kept.values() for line in lines)
    return used + (len(_notice(dropped)) if dropped else 0)
