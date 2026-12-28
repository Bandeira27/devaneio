"""Servidor HTTP para jogar em grupo: uma mesa por partida.

Aqui só o serviço e os modelos; o adaptador HTTP fica em ``devaneio.server.http``, para
quem usa os serviços não carregar o FastAPI.
"""

from .app import TableService
from .catalog import Catalog
from .errors import ApiFailure
from .storage import Storage

__all__ = ["ApiFailure", "Catalog", "Storage", "TableService"]
