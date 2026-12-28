"""${message}."""

from alembic import op
import sqlalchemy as sa

revision = ${repr(up_revision)}
down_revision = ${repr(down_revision)}


def upgrade() -> None:
    """Leva o banco à versão ${int(up_revision)}."""
    ${upgrades if upgrades else "pass"}
