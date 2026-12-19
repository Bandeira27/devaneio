"""A rotina de backup do servidor: uma cópia do banco por intervalo, guardando só as mais novas."""

from __future__ import annotations

import calendar
import re
import sys
import threading
import time
from collections.abc import Callable
from pathlib import Path

from .database import Database

DEFAULT_EVERY = 24 * 3600.0
DEFAULT_KEEP = 14
_CHECK_EVERY = 3600.0  # de quanto em quanto tempo a rotina confere se já é hora
_STAMP = "%Y%m%dT%H%M%SZ"
_NAME = re.compile(r"^backup-(\d{8}T\d{6}Z)\.db$")


class BackupRoutine:
    """Grava ``backup-<data UTC>.db`` na pasta, de ``every`` em ``every`` segundos, e mantém as ``keep`` mais novas.

    A hora da última cópia vem do nome do arquivo, então um servidor reiniciado não repete a cópia dentro do intervalo.
    Só apaga o que tem o nome das próprias cópias: qualquer outro arquivo da pasta fica onde está.
    """

    def __init__(
        self,
        db: Database,
        folder: Path,
        *,
        every: float = DEFAULT_EVERY,
        keep: int = DEFAULT_KEEP,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self._db = db
        self._folder = Path(folder)
        self._every = every
        self._keep = keep
        self._clock = clock
        self._stopped = threading.Event()
        self._thread: threading.Thread | None = None
        self.failures = 0  # rodadas que falharam desde que o servidor subiu

    def backup_if_due(self) -> Path | None:
        """Grava uma cópia se a última é mais velha que o intervalo (ou não há); devolve o arquivo, ou ``None``."""
        self._folder.mkdir(parents=True, exist_ok=True, mode=0o700)
        self._folder.chmod(0o700)
        now = self._clock()
        copies = self._copies()
        if copies and now - copies[-1][0] < self._every:
            return None
        target = self._folder / f"backup-{time.strftime(_STAMP, time.gmtime(now))}.db"
        self._db.backup_to(target, exclusive=True)
        for _, old in self._copies()[: -self._keep]:
            old.unlink(missing_ok=True)
        return target

    def last_success(self) -> float | None:
        """Quando foi tirada a cópia mais nova da pasta (segundos desde 1970, UTC), ou ``None`` se não há nenhuma."""
        if not self._folder.is_dir():
            return None
        copies = self._copies()
        return copies[-1][0] if copies else None

    def start(self) -> None:
        """Começa a rotina numa thread de fundo: uma conferência já na partida e depois uma por hora."""
        self._thread = threading.Thread(target=self._run, name="backup", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        """Pede para parar e espera a rodada em andamento terminar."""
        self._stopped.set()
        if self._thread is not None:
            self._thread.join()

    def _run(self) -> None:
        while True:
            try:
                self.backup_if_due()
            except Exception as exc:  # noqa: BLE001 — a rotina nunca derruba o servidor; tenta de novo na próxima hora
                self.failures += 1
                print(f"aviso: backup automático falhou: {exc}", file=sys.stderr)
            if self._stopped.wait(min(self._every, _CHECK_EVERY)):
                return

    def _copies(self) -> list[tuple[float, Path]]:
        """As cópias da pasta como (instante em que foram tiradas, arquivo), da mais velha para a mais nova."""
        found: list[tuple[float, Path]] = []
        for path in self._folder.iterdir():
            match = _NAME.match(path.name)
            if match is not None:
                taken = calendar.timegm(time.strptime(match.group(1), _STAMP))
                found.append((float(taken), path))
        return sorted(found)
