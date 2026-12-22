"""Cliente mínimo para o formato OpenAI ``POST {base_url}/chat/completions``.

Só biblioteca padrão. Serve a qualquer servidor que fale esse formato (nuvem ou modelo
local). Quando ``json_mode`` está ligado, pede ``response_format: json_object``; se o
servidor recusar (HTTP 400/422, comum em servidores locais), repete sem o campo e deixa a
validação do JSON a cargo de quem chamou.
"""

from __future__ import annotations

import json
import time
import urllib.error
import urllib.request
from collections.abc import Callable, Iterator, Mapping, Sequence
from http.client import HTTPException, HTTPResponse
from typing import Any, Protocol

from .config import LlmConfig
from .errors import LlmError
from .text import clean_text


class ChatClient(Protocol):
    """O que o jogo pede a um servidor de LLM: uma descrição e uma conclusão de conversa."""

    @property
    def description(self) -> str:
        """Modelo e servidor, para mostrar ao jogador."""
        ...

    def complete(
        self,
        messages: Sequence[Mapping[str, str]],
        *,
        json_mode: bool = False,
        temperature: float | None = None,
    ) -> str:
        """Envia as mensagens e devolve o texto da resposta; `LlmError` se falhar."""
        ...

    def stream(
        self,
        messages: Sequence[Mapping[str, str]],
        *,
        on_text: Callable[[str], None],
        temperature: float | None = None,
    ) -> str:
        """Como ``complete``, entregando cada pedaço da resposta a ``on_text`` enquanto chega.

        Sem streaming no servidor, ``on_text`` não é chamado e vale o texto devolvido.
        """
        ...


# Teto do que se junta de uma resposta em streaming: muito acima de qualquer narração válida.
MAX_STREAM_CHARS = 20_000
MAX_STREAM_LINE = 65_536
# Prazo total do stream, em múltiplos do timeout de cada leitura.
STREAM_TIMEOUTS = 2
# Teto da resposta inteira (sem streaming): muito acima de um rascunho de campanha.
MAX_RESPONSE_BYTES = 2 * 1024 * 1024
MAX_ERROR_BYTES = 64 * 1024  # do corpo de um erro, lê-se só o começo


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """Não segue redirecionamento: o ``Authorization`` iria junto para o servidor de destino, que o dono não escolheu."""

    def redirect_request(self, *_args: Any, **_kwargs: Any) -> None:
        """Recusa seguir: devolver ``None`` faz o 3xx virar um ``HTTPError`` comum."""
        return None


_OPENER = urllib.request.build_opener(_NoRedirect)


class _HttpStatus(Exception):
    def __init__(self, status: int, detail: str) -> None:
        super().__init__(status, detail)
        self.status = status
        self.detail = detail


class OpenAiCompatClient:
    """Cliente para qualquer servidor no formato OpenAI chat/completions."""

    def __init__(self, config: LlmConfig, *, temperature: float = 0.7) -> None:
        self.config = config
        self.temperature = temperature

    @property
    def description(self) -> str:
        """Modelo e servidor, para mostrar ao jogador."""
        return self.config.description

    def complete(
        self,
        messages: Sequence[Mapping[str, str]],
        *,
        json_mode: bool = False,
        temperature: float | None = None,
    ) -> str:
        """Envia as mensagens e devolve o texto da resposta; `LlmError` se falhar."""
        payload: dict[str, Any] = {
            "model": self.config.model,
            "messages": [dict(m) for m in messages],
            "temperature": self.temperature if temperature is None else temperature,
        }
        if json_mode:
            payload["response_format"] = {"type": "json_object"}
        try:
            try:
                return self._post(payload)
            except _HttpStatus as exc:
                if not (json_mode and exc.status in (400, 422)):
                    raise
                payload.pop("response_format")
                return self._post(payload)
        except _HttpStatus as exc:
            raise LlmError(f"o servidor respondeu HTTP {exc.status}: {exc.detail}") from None

    def stream(
        self,
        messages: Sequence[Mapping[str, str]],
        *,
        on_text: Callable[[str], None],
        temperature: float | None = None,
    ) -> str:
        """Como ``complete``, entregando cada pedaço da resposta a ``on_text`` enquanto chega.

        Se o servidor recusa o ``stream`` (HTTP 400/422) ou o ignora, vale a resposta inteira.
        """
        payload: dict[str, Any] = {
            "model": self.config.model,
            "messages": [dict(m) for m in messages],
            "temperature": self.temperature if temperature is None else temperature,
            "stream": True,
        }
        try:
            return self._post(payload, on_text)
        except _HttpStatus as exc:
            if exc.status not in (400, 422):
                raise LlmError(f"o servidor respondeu HTTP {exc.status}: {exc.detail}") from None
        return self.complete(messages, temperature=temperature)

    def _post(self, payload: dict[str, Any], on_text: Callable[[str], None] | None = None) -> str:
        url = self.config.base_url.rstrip("/") + "/chat/completions"
        headers = {"Content-Type": "application/json", "User-Agent": "devaneio"}
        if self.config.api_key:
            headers["Authorization"] = f"Bearer {self.config.api_key}"
        # O esquema http(s) já foi validado em LlmConfig (config.py), antes de chegar aqui.
        request = urllib.request.Request(  # noqa: S310 — esquema http(s) validado em LlmConfig
            url, data=json.dumps(payload).encode("utf-8"), headers=headers, method="POST"
        )
        deadline = time.monotonic() + self.config.timeout * STREAM_TIMEOUTS
        try:
            with _OPENER.open(request, timeout=self.config.timeout) as response:
                if on_text and response.headers.get_content_type() == "text/event-stream":
                    return _read_stream(response, on_text, deadline)
                raw = _read_whole(response, deadline)
        except urllib.error.HTTPError as exc:
            raise _HttpStatus(exc.code, _snippet(exc, self.config.api_key)) from None
        except (
            UnicodeError
        ):  # chave com caractere fora de ASCII no cabeçalho: sem repetir o texto original
            raise LlmError("a chave de acesso tem caracteres inválidos") from None
        except (urllib.error.URLError, OSError, HTTPException) as exc:  # timeout e corte
            reason = getattr(exc, "reason", exc)
            raise LlmError(f"falha de conexão com {self.config.host}: {reason}") from None

        try:
            content = json.loads(raw)["choices"][0]["message"]["content"]
        except (ValueError, KeyError, IndexError, TypeError, RecursionError):
            raise LlmError("resposta fora do formato chat/completions") from None
        if not isinstance(content, str) or not content.strip():
            raise LlmError("o modelo devolveu uma resposta vazia")
        return content


def _read_whole(response: HTTPResponse, deadline: float) -> bytes:
    """A resposta inteira, com teto de tamanho e prazo total (o ``timeout`` do socket vale por leitura)."""
    received = bytearray()
    while chunk := response.read1(MAX_STREAM_LINE):
        if time.monotonic() > deadline:
            raise LlmError("o modelo demorou demais para terminar a resposta")
        received += chunk
        if len(received) > MAX_RESPONSE_BYTES:
            raise LlmError("resposta longa demais")
    return bytes(received)


def _lines(response: HTTPResponse, deadline: float) -> Iterator[bytes]:
    """As linhas do stream, com teto de tamanho e prazo total.

    O ``timeout`` do socket vale por leitura: sozinho, um servidor que só manda keep-alive
    prenderia o pedido para sempre. Por isso se lê o que houver (``read1``) e se confere o relógio.
    """
    pending = b""
    while chunk := response.read1(MAX_STREAM_LINE):
        if time.monotonic() > deadline:
            raise LlmError("o modelo demorou demais para terminar a resposta")
        *lines, pending = (pending + chunk).split(b"\n")
        yield from lines
        if len(pending) > MAX_STREAM_LINE:
            raise LlmError("resposta longa demais")
    if pending:
        yield pending


def _read_stream(response: HTTPResponse, on_text: Callable[[str], None], deadline: float) -> str:
    """Lê os eventos ``data:`` até o fim anunciado; conexão que acaba antes disso é erro."""
    parts: list[str] = []
    size = 0
    finished = False
    for line in _lines(response, deadline):
        if not line.startswith(b"data:"):
            continue
        data = line[5:].strip()
        if data == b"[DONE]":
            finished = True
            break
        try:
            choices = json.loads(data)["choices"]
            if choices == []:  # bloco só de uso ou de filtro, sem texto
                continue
            choice = choices[0]
            delta = (choice.get("delta") or {}).get("content") or ""
            finished = bool(choice.get("finish_reason"))
        except (ValueError, KeyError, IndexError, TypeError, AttributeError, RecursionError):
            raise LlmError("resposta fora do formato chat/completions") from None
        if not isinstance(delta, str):
            raise LlmError("resposta fora do formato chat/completions")
        if delta:
            size += len(delta)
            if size > MAX_STREAM_CHARS:
                raise LlmError("resposta longa demais")
            parts.append(delta)
            on_text(delta)
        if finished:
            break  # o que vem depois do fim anunciado não interessa, com ou sem [DONE]
    if not finished:
        raise LlmError("a resposta do modelo foi interrompida")
    content = "".join(parts)
    if not content.strip():
        raise LlmError("o modelo devolveu uma resposta vazia")
    return content


def _snippet(error: urllib.error.HTTPError, key: str | None) -> str:
    """O começo do corpo de um erro, para o log de quem roda o servidor: sem a chave e sem caracteres de controle.

    Um servidor (ou um gateway em depuração) pode devolver o cabeçalho que recebeu. A limpeza vem antes da troca da
    chave, para um invisível no meio dela não a esconder da busca; o corte vem por último.
    """
    try:
        text = error.read(MAX_ERROR_BYTES).decode("utf-8", errors="replace")
    except OSError:
        text = ""
    text = clean_text(text or str(error.reason))
    if key:
        text = text.replace(key, "***")
    return text[:200]
