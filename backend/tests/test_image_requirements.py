"""A imagem instala versões travadas: elas têm de cobrir o que o ``pyproject.toml`` pede."""

import re
import tomllib
from pathlib import Path

from packaging.requirements import Requirement

BACKEND = Path(__file__).parent.parent


def test_every_dependency_is_pinned_with_a_hash_to_an_accepted_version():
    project = tomllib.loads((BACKEND / "pyproject.toml").read_text(encoding="utf-8"))
    locked = (BACKEND / "requirements-image.txt").read_text(encoding="utf-8")
    pins = dict(re.findall(r"^([a-z0-9-]+)==([^ ;\\]+)[^\n]*\\\n\s+--hash=", locked, re.MULTILINE))

    for wanted in [*project["project"]["dependencies"], *project["build-system"]["requires"]]:
        requirement = Requirement(wanted)
        assert pins.get(requirement.name) is not None, f"{requirement.name} sem versão travada"
        assert requirement.specifier.contains(pins[requirement.name]), wanted
