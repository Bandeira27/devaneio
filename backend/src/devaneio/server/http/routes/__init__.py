"""As rotas da API, um módulo por assunto. ``ROUTERS`` é a lista que o app serve e a referência descreve."""

from . import accounts, editor, host, play, tables

ROUTERS = (*tables.ROUTERS, *play.ROUTERS, *host.ROUTERS, *editor.ROUTERS, *accounts.ROUTERS)

__all__ = ["ROUTERS"]
