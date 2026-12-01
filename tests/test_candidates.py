"""Turning-point candidates."""

from conftest import make_matches

from epl_rank_race.candidates import find_candidates
from epl_rank_race.table import build_table


def _frame(rows):
    g = build_table(make_matches(rows))
    g["code"] = g["club"].str.upper()
    g["opp_code"] = g["opp"].str.upper()
    return g


def test_win_streak_and_upsets():
    dates = [f"{d:02d}/08/2020" for d in range(1, 6)]
    # Aaa is the big underdog at home and wins five times in a row
    rows = [(d, "Aaa", "Bbb", 1, 0, 0, 0, 10.0, 6.0, 1.2) for d in dates]
    c = find_candidates(_frame(rows), "2020-21")
    aaa = c[c["club"] == "AAA"]
    streak = aaa[aaa["kind"] == "win_streak"]
    assert len(streak) == 1 and "5 in a row" in streak["detail"].item()
    assert (aaa["kind"] == "upset_win").sum() == 5
    bbb = c[c["club"] == "BBB"]
    assert (bbb["kind"] == "loss_streak").sum() == 1
    assert (bbb["kind"] == "upset_loss").sum() == 5


def test_short_streak_not_reported():
    dates = [f"{d:02d}/08/2020" for d in range(1, 4)]
    rows = [(d, "Aaa", "Bbb", 1, 0, 0, 0, 2.0, 3.4, 4.0) for d in dates]
    c = find_candidates(_frame(rows), "2020-21")
    assert not c["kind"].str.endswith("streak").any()
    assert c["include"].eq("").all()
