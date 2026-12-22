"""Dublês para testar o LLM sem rede: um servidor HTTP local no formato OpenAI e um
cliente roteirizado."""

from __future__ import annotations

import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


def sse(*deltas: str, done: bool = True) -> bytes:
    """O corpo de uma resposta em streaming no formato OpenAI, um ``data:`` por pedaço."""
    lines = [f"data: {json.dumps({'choices': [{'delta': {'content': d}}]})}" for d in deltas]
    if done:
        lines.append("data: [DONE]")
    return "".join(f"{line}\n\n" for line in lines).encode()


class FakeLlmServer:
    """``respond(body) -> (status, payload)``: str vira ``choices[0].message.content``;
    dict/list é o corpo JSON cru; bytes é o corpo cru. Guarda cada requisição em ``requests``."""

    def __init__(self, respond):
        self.respond = respond
        self.requests: list[dict] = []

    def __enter__(self) -> FakeLlmServer:
        outer = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                length = int(self.headers.get("Content-Length", 0))
                body = json.loads(self.rfile.read(length))
                outer.requests.append(
                    {
                        "path": self.path,
                        "authorization": self.headers.get("Authorization"),
                        "json": body,
                    }
                )
                status, payload = outer.respond(body)
                if isinstance(payload, str):
                    payload = {"choices": [{"message": {"role": "assistant", "content": payload}}]}
                data = payload if isinstance(payload, bytes) else json.dumps(payload).encode()
                self.send_response(status)
                kind = "text/event-stream" if data.startswith(b"data:") else "application/json"
                self.send_header("Content-Type", kind)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def log_message(self, *args):
                pass

        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.httpd.daemon_threads = True
        self.thread = threading.Thread(
            target=lambda: self.httpd.serve_forever(poll_interval=0.02), daemon=True
        )
        self.thread.start()
        self.base_url = f"http://127.0.0.1:{self.httpd.server_address[1]}/v1"
        return self

    def __exit__(self, *exc) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()


class TruncatedChunkedServer:
    """Manda um pedaço em ``Transfer-Encoding: chunked`` e fecha sem o pedaço final.

    ``missing``: quantos bytes o pedaço anuncia a mais do que manda (queda no meio dele).
    """

    def __init__(self, data: bytes, *, missing: int = 0):
        self.data = data
        self.missing = missing

    def __enter__(self) -> TruncatedChunkedServer:
        data, size = self.data, len(self.data) + self.missing
        tail = b"" if self.missing else b"\r\n"

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def do_POST(self):
                self.rfile.read(int(self.headers.get("Content-Length", 0)))
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.send_header("Transfer-Encoding", "chunked")
                self.end_headers()
                self.wfile.write(f"{size:x}\r\n".encode() + data + tail)
                self.close_connection = True

            def log_message(self, *args):
                pass

        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.httpd.daemon_threads = True
        threading.Thread(
            target=lambda: self.httpd.serve_forever(poll_interval=0.02), daemon=True
        ).start()
        self.base_url = f"http://127.0.0.1:{self.httpd.server_address[1]}/v1"
        return self

    def __exit__(self, *exc) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()


class ScriptedClient:
    """Cliente falso: devolve respostas em ordem; uma Exception na fila é levantada."""

    description = "cliente falso"

    def __init__(self, *replies):
        self.replies = list(replies)
        self.calls: list[dict] = []

    def complete(self, messages, *, json_mode=False, temperature=None):
        self.calls.append(
            {
                "messages": [dict(m) for m in messages],
                "json_mode": json_mode,
                "temperature": temperature,
            }
        )
        reply = self.replies.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return reply

    def stream(self, messages, *, on_text, temperature=None):
        """Como ``complete``; uma resposta em lista chega pedaço a pedaço, e uma exceção no meio dela interrompe."""
        reply = self.complete(messages, temperature=temperature)
        parts = reply if isinstance(reply, list) else [reply]
        for part in parts:
            if isinstance(part, Exception):
                raise part
            on_text(part)
        return "".join(parts)
