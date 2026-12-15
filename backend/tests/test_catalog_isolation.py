"""O catálogo dos testes não é a pasta `campaigns/` do repositório (#99)."""

from conftest import CAMPAIGN_PATH, REPO_CAMPAIGN_PATH


def test_the_test_catalog_is_not_the_repository_folder():
    # Quem grava uma campanha em `campaigns/` (o editor, a geração com a IA) não pode quebrar os testes do servidor.
    assert CAMPAIGN_PATH.parent != REPO_CAMPAIGN_PATH.parent
    assert CAMPAIGN_PATH.read_bytes() == REPO_CAMPAIGN_PATH.read_bytes()
