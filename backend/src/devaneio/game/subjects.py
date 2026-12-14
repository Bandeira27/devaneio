"""De qual item da campanha é cada erro ou aviso do editor.

As frases das conferências começam pelo item (o id fica na abertura: é ela que liga a frase ao item; o resto da frase
fala a língua do editor) (``marco 'id'``, ``npc 'id'``...) ou citam um recurso
(``recurso 'ID'``, ``usa 'ID'``). Este é o **único** lugar que liga a frase ao item: o editor recebe o
resultado em ``about`` e não lê o texto. Frase nova que fale de um item entra aqui, com teste em
``test_subjects.py``.
"""

from __future__ import annotations

from devaneio.rules import ItemKind, ItemRef
from devaneio.schema import Campaign


def subjects_of(text: str, campaign: Campaign) -> tuple[ItemRef, ...]:
    """Os itens da campanha de que a frase fala.

    Marco, fato, NPC e regra são os que a frase abre dizendo (``marco 'id'``, ``fato 'id'``, ``npc 'id'``,
    ``regra 'id'``). Um recurso é todo o que ela cita (``recurso 'ID'``, a fórmula que ``usa 'ID'``, ``id 'ID'`` e
    ``id duplicado 'ID'``), inclusive numa frase de marco: ela é dos dois.
    """
    found: list[ItemRef] = []
    opening: tuple[tuple[ItemKind, str, list[str]], ...] = (
        ("beat", "marco", [x.id for x in campaign.beats]),
        ("fact", "fato", [x.id for x in campaign.facts]),
        ("npc", "npc", [x.id for x in campaign.npcs]),
        ("rule", "regra", [x.id for x in campaign.rules]),
    )
    for kind, word, ids in opening:
        found += [ItemRef(kind, i) for i in ids if text.startswith(f"{word} '{i}'")]
    for resource in campaign.resources:
        cites = (
            f"recurso '{resource.id}'",
            f"usa '{resource.id}'",
            f"id '{resource.id}'",
            f"id duplicado '{resource.id}'",
        )
        if any(cite in text for cite in cites):
            found.append(ItemRef("resource", resource.id))
    return tuple(dict.fromkeys(found))
