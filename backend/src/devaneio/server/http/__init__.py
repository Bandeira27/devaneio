"""O adaptador HTTP do servidor, em FastAPI sobre uvicorn: traduz pedidos em chamadas aos serviços.

``serving`` cuida das conexões; ``perimeter``, do que vale para todo pedido; ``body``, da leitura do corpo; ``routes``,
das rotas; ``files``, do app construído; ``openapi``, da referência. Desenho em ``docs/seguranca-servidor.md``, item 14.
"""

from .serving import DEFAULT_MAX_CONNECTIONS, WebServer, make_server

__all__ = ["DEFAULT_MAX_CONNECTIONS", "WebServer", "make_server"]
