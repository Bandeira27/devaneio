"""O que um handler devolve: um modelo ou uma lista deles, que o adaptador HTTP serializa."""

from __future__ import annotations

from collections.abc import Sequence

from pydantic import BaseModel

type Payload = BaseModel | Sequence[BaseModel]
