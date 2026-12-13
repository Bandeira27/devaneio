from devaneio.llm.memory import fit_recap
from devaneio.schema import Recap, RecapLine


def lines(prefix: str, count: int, *, size: int = 40) -> list[RecapLine]:
    """``count`` lembranças do mais antigo ao mais novo, cada uma com ``size`` caracteres de texto."""
    return [RecapLine(turn=i, text=f"{prefix}{i}".ljust(size, ".")) for i in range(count)]


def full() -> Recap:
    return Recap(
        now=[RecapLine(turn=9, text="Local: Ruínas"), RecapLine(turn=9, text="Aqui: Vael")],
        here=lines("aqui", 3),
        beats=lines("marco", 2),
        before=lines("antes", 3),
        elsewhere=lines("fora", 3),
    )


def total(fitted: dict[str, list[str]]) -> int:
    return sum(len(line) for section in fitted.values() for line in section)


def test_everything_fits_when_the_limit_is_wide():
    fitted = fit_recap(full(), 5000)
    assert list(fitted) == ["agora", "aqui", "marcos", "antes", "em_outros_locais"]
    assert fitted["agora"] == ["Local: Ruínas", "Aqui: Vael"]
    assert len(fitted["aqui"]) == 3
    assert "aviso" not in fitted


def test_lines_carry_the_turn_except_the_present():
    fitted = fit_recap(full(), 5000)
    assert fitted["aqui"][1].startswith("turno 1: aqui1")
    assert fitted["agora"][0] == "Local: Ruínas"


def test_an_empty_memory_is_empty():
    assert fit_recap(Recap(), 1500) == {}


def test_the_result_never_goes_over_the_limit():
    for limit in (80, 200, 400, 700, 1500):
        assert total(fit_recap(full(), limit)) <= limit


def test_what_is_in_scene_is_the_last_to_go():
    # Cabe o presente e a história com quem está aqui; o resto sai, na ordem de prioridade.
    fitted = fit_recap(full(), 330)
    assert "em_outros_locais" not in fitted
    assert "antes" not in fitted
    assert fitted["agora"] == ["Local: Ruínas", "Aqui: Vael"]
    assert "aqui" in fitted


def test_cuts_follow_the_priority_one_section_at_a_time():
    wide = fit_recap(full(), 5000)
    order = []
    for limit in range(total(wide), 0, -1):
        kept = {k for k, v in fit_recap(full(), limit).items() if v and k != "aviso"}
        gone = [
            k for k in ("em_outros_locais", "antes", "marcos", "aqui", "agora") if k not in kept
        ]
        for key in gone:
            if key not in order:
                order.append(key)
    assert order == ["em_outros_locais", "antes", "marcos", "aqui", "agora"]


def test_the_oldest_lines_of_a_section_go_first():
    recap = Recap(here=lines("aqui", 5))
    fitted = fit_recap(recap, 160)
    assert fitted["aqui"][-1].startswith("turno 4: aqui4")
    assert not any("aqui0" in line for line in fitted["aqui"])


def test_the_cut_is_announced_with_the_count():
    recap = Recap(here=lines("aqui", 6))
    fitted = fit_recap(recap, 200)
    kept = len(fitted["aqui"])
    assert fitted["aviso"] == [f"(mais {6 - kept} lembranças não couberam)"]


def test_a_single_cut_line_is_in_the_singular():
    recap = Recap(here=lines("aqui", 4))
    fitted = fit_recap(recap, total(fit_recap(recap, 5000)) - 5)
    assert fitted["aviso"] == ["(mais 1 lembrança não coube)"]


def test_the_present_is_trimmed_only_as_a_last_resort():
    recap = Recap(
        now=[
            RecapLine(turn=0, text="Local: Ruínas do Templo"),
            RecapLine(turn=0, text="Aqui: Vael"),
        ],
        here=lines("aqui", 2),
    )
    fitted = fit_recap(recap, 60)
    assert fitted["agora"][0] == "Local: Ruínas do Templo"
    assert total(fitted) <= 60
