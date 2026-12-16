"""Configuração do LLM, só por variáveis de ambiente.

A chave nunca é gravada em arquivo de partida, campanha ou repositório, e não aparece no
``repr``. O LLM é opcional: sem URL e modelo configurados, o jogo roda só com o motor.
"""

from __future__ import annotations

import ipaddress
from collections.abc import Mapping
from dataclasses import dataclass, field
from urllib.parse import urlparse

from .errors import LlmError

ENV_BASE_URL = "DEVANEIO_LLM_BASE_URL"
ENV_MODEL = "DEVANEIO_LLM_MODEL"
ENV_API_KEY = "DEVANEIO_LLM_API_KEY"
ENV_TIMEOUT = "DEVANEIO_LLM_TIMEOUT"


def _is_this_machine(hostname: str) -> bool:
    """``localhost``, ``*.localhost`` ou um endereço de loopback (127.0.0.0/8, ::1).

    A tela repete esta regra em ``isRemote`` (``llm-settings.store.ts``): mudou aqui, mude lá.
    """
    host = hostname.lower().rstrip(".")
    if host == "localhost" or host.endswith(".localhost"):
        return True
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        return False
    if isinstance(address, ipaddress.IPv6Address) and address.ipv4_mapped is not None:
        address = address.ipv4_mapped  # ::ffff:127.0.0.1 é o loopback IPv4 escrito em IPv6
    return address.is_loopback


@dataclass(frozen=True)
class LlmConfig:
    """Para onde e como falar com o LLM, lido do ambiente."""

    base_url: str  # ex.: https://api.openai.com/v1 ou http://localhost:11434/v1
    model: str
    api_key: str | None = field(default=None, repr=False)
    timeout: float = 60.0

    @property
    def host(self) -> str:
        """``host[:porta]`` sem usuário e senha da URL: aparece em mensagens e avisos."""
        parsed = urlparse(self.base_url)
        name = parsed.hostname or ""
        if ":" in name:  # IPv6: os colchetes separam o endereço da porta
            name = f"[{name}]"
        port = f":{parsed.port}" if parsed.port else ""
        return f"{name}{port}"

    @property
    def key_in_clear(self) -> bool:
        """A chave viajaria sem criptografia: endereço ``http://`` fora da própria máquina, com chave definida.

        ``localhost`` (e ``*.localhost``) e o loopback não contam, para não atrapalhar um Ollama local. Sem chave não
        há o que expor, e o texto da partida sozinho já é coberto pelo aviso de privacidade.
        """
        parsed = urlparse(self.base_url)
        return (
            self.api_key is not None
            and parsed.scheme.lower() == "http"
            and not _is_this_machine(parsed.hostname or "")
        )

    @property
    def clear_key_warning(self) -> str | None:
        """O aviso em português para quem configurou, ou ``None``. Cita o servidor, nunca a chave."""
        if not self.key_in_clear:
            return None
        return (
            f"a chave do LLM vai sem criptografia para {self.host}, porque o endereço é http:// fora desta máquina; "
            "use https:// ou um servidor na própria máquina."
        )

    @property
    def description(self) -> str:
        """Modelo e servidor, sem a chave."""
        return f"{self.model} em {self.host}"

    @classmethod
    def from_env(cls, env: Mapping[str, str]) -> LlmConfig | None:
        """``None`` se URL base ou modelo faltam (LLM desligado). Valor malformado é erro."""
        base_url = env.get(ENV_BASE_URL, "").strip()
        model = env.get(ENV_MODEL, "").strip()
        if not base_url or not model:
            return None
        parsed = urlparse(base_url)
        if parsed.scheme not in ("http", "https") or not parsed.netloc:
            raise LlmError(f"{ENV_BASE_URL} inválida: use http:// ou https:// com host")
        timeout = 60.0
        raw_timeout = env.get(ENV_TIMEOUT, "").strip()
        if raw_timeout:
            try:
                timeout = float(raw_timeout)
            except ValueError:
                raise LlmError(f"{ENV_TIMEOUT} inválido: {raw_timeout!r} não é número") from None
            if timeout <= 0:
                raise LlmError(f"{ENV_TIMEOUT} precisa ser positivo")
        api_key = env.get(ENV_API_KEY, "").strip() or None
        return cls(base_url=base_url, model=model, api_key=api_key, timeout=timeout)
