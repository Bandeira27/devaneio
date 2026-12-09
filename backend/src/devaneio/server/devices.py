"""Um rótulo curto para o aparelho de uma sessão ("Firefox no Linux"), tirado do ``User-Agent``.

Só serve para a pessoa reconhecer a própria sessão na lista de aparelhos; não identifica nem autentica ninguém.
"""

from __future__ import annotations

# A ordem importa: o Edge e o Opera também dizem "Chrome", e o Chrome diz "Safari".
_BROWSERS = (
    ("Edg/", "Edge"),
    ("OPR/", "Opera"),
    ("Firefox/", "Firefox"),
    ("Chrome/", "Chrome"),
    ("Safari/", "Safari"),
)
# Idem: o Android diz "Linux", e o iPhone diz "Mac OS X".
_SYSTEMS = (
    ("Android", "Android"),
    ("iPhone", "iPhone"),
    ("iPad", "iPad"),
    ("Windows", "Windows"),
    ("Mac OS X", "macOS"),
    ("Linux", "Linux"),
)


def device_label(user_agent: str | None) -> str:
    """O rótulo "Navegador no Sistema" do ``User-Agent``; só um dos dois, se só um é reconhecido; senão, vazio."""
    text = user_agent or ""
    browser = next((name for mark, name in _BROWSERS if mark in text), "")
    system = next((name for mark, name in _SYSTEMS if mark in text), "")
    if browser and system:
        return f"{browser} no {system}"
    return browser or system
