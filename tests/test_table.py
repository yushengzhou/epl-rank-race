"""Table builder: official final tables, tiebreaks, deductions, half-time table."""

from itertools import pairwise

import pytest
from conftest import make_matches

from epl_rank_race.config import SEASONS, Adjustment
from epl_rank_race.table import build_table, final_table

# Official final Premier League tables: (club as named by football-data, points, goal difference),
# in finishing order. 2023-24 includes the points deductions (Everton -8, Nottingham Forest -4).
OFFICIAL = {
    "2019-20": [
        ("Liverpool", 99, 52), ("Man City", 81, 67), ("Man United", 66, 30), ("Chelsea", 66, 15),
        ("Leicester", 62, 26), ("Tottenham", 59, 14), ("Wolves", 59, 11), ("Arsenal", 56, 8),
        ("Sheffield United", 54, 0), ("Burnley", 54, -7), ("Southampton", 52, -9),
        ("Everton", 49, -12), ("Newcastle", 44, -20), ("Crystal Palace", 43, -19),
        ("Brighton", 41, -15), ("West Ham", 39, -13), ("Aston Villa", 35, -26),
        ("Bournemouth", 34, -25), ("Watford", 34, -28), ("Norwich", 21, -49),
    ],
    "2020-21": [
        ("Man City", 86, 51), ("Man United", 74, 29), ("Liverpool", 69, 26), ("Chelsea", 67, 22),
        ("Leicester", 66, 18), ("West Ham", 65, 15), ("Tottenham", 62, 23), ("Arsenal", 61, 16),
        ("Leeds", 59, 8), ("Everton", 59, -1), ("Aston Villa", 55, 9), ("Newcastle", 45, -16),
        ("Wolves", 45, -16), ("Crystal Palace", 44, -25), ("Southampton", 43, -21),
        ("Brighton", 41, -6), ("Burnley", 39, -22), ("Fulham", 28, -26), ("West Brom", 26, -41),
        ("Sheffield United", 23, -43),
    ],
    "2021-22": [
        ("Man City", 93, 73), ("Liverpool", 92, 68), ("Chelsea", 74, 43), ("Tottenham", 71, 29),
        ("Arsenal", 69, 13), ("Man United", 58, 0), ("West Ham", 56, 9), ("Leicester", 52, 3),
        ("Brighton", 51, -2), ("Wolves", 51, -5), ("Newcastle", 49, -18),
        ("Crystal Palace", 48, 4), ("Brentford", 46, -8), ("Aston Villa", 45, -2),
        ("Southampton", 40, -24), ("Everton", 39, -23), ("Leeds", 38, -37), ("Burnley", 35, -19),
        ("Watford", 23, -43), ("Norwich", 22, -61),
    ],
    "2022-23": [
        ("Man City", 89, 61), ("Arsenal", 84, 45), ("Man United", 75, 15), ("Newcastle", 71, 35),
        ("Liverpool", 67, 28), ("Brighton", 62, 19), ("Aston Villa", 61, 5), ("Tottenham", 60, 7),
        ("Brentford", 59, 12), ("Fulham", 52, 2), ("Crystal Palace", 45, -9), ("Chelsea", 44, -9),
        ("Wolves", 41, -27), ("West Ham", 40, -13), ("Bournemouth", 39, -34),
        ("Nott'm Forest", 38, -30), ("Everton", 36, -23), ("Leicester", 34, -17),
        ("Leeds", 31, -30), ("Southampton", 25, -37),
    ],
    "2023-24": [
        ("Man City", 91, 62), ("Arsenal", 89, 62), ("Liverpool", 82, 45), ("Aston Villa", 68, 15),
        ("Tottenham", 66, 13), ("Chelsea", 63, 14), ("Newcastle", 60, 23), ("Man United", 60, -1),
        ("West Ham", 52, -14), ("Crystal Palace", 49, -1), ("Brighton", 48, -7),
        ("Bournemouth", 48, -13), ("Fulham", 47, -6), ("Wolves", 46, -15), ("Everton", 40, -11),
        ("Brentford", 39, -9), ("Nott'm Forest", 32, -18), ("Luton", 26, -33), ("Burnley", 24, -37),
        ("Sheffield United", 16, -69),
    ],
    "2024-25": [
        ("Liverpool", 84, 45), ("Arsenal", 74, 35), ("Man City", 71, 28), ("Chelsea", 69, 21),
        ("Newcastle", 66, 21), ("Aston Villa", 66, 7), ("Nott'm Forest", 65, 12),
        ("Brighton", 61, 7), ("Bournemouth", 56, 12), ("Brentford", 56, 9), ("Fulham", 54, 0),
        ("Crystal Palace", 53, 0), ("Everton", 48, -2), ("West Ham", 43, -16),
        ("Man United", 42, -10), ("Wolves", 42, -15), ("Tottenham", 38, -1),
        ("Leicester", 25, -47), ("Ipswich", 22, -46), ("Southampton", 12, -60),
    ],
}


@pytest.mark.parametrize("label", list(OFFICIAL))
def test_final_table_matches_official(label, season_matches):
    s = SEASONS[label]
    g = build_table(season_matches[label], adjustments=s.adjustments)
    got = [(r.club, r.c_pts, r.c_gd) for r in final_table(g).itertuples()]
    assert got == OFFICIAL[label]


@pytest.mark.parametrize("label", list(OFFICIAL))
def test_every_club_plays_38(label, season_matches):
    g = build_table(season_matches[label])
    assert g.groupby("club")["round"].max().eq(38).all()
    assert g["club"].nunique() == 20


def test_relegated_clubs_leave_the_league(season_matches):
    """Each season relegates 3, and exactly the bottom 3 are absent the next season."""
    labels = list(SEASONS)
    for this, nxt in pairwise(labels):
        s = SEASONS[this]
        assert s.relegated == 3
        bottom = {club for club, _, _ in OFFICIAL[this][-s.relegated :]}
        survivors = {club for club, _, _ in OFFICIAL[this][: -s.relegated]}
        next_clubs = set(season_matches[nxt]["home"])
        assert bottom.isdisjoint(next_clubs)
        assert survivors <= next_clubs


def test_champions_league_places():
    assert {k: v.cl_places for k, v in SEASONS.items()} == {
        "2019-20": 4, "2020-21": 4, "2021-22": 4, "2022-23": 4, "2023-24": 4, "2024-25": 5,
    }


def _mini_league():
    # four clubs, crafted so that points, GD and GF each decide something
    return make_matches([
        ("01/08/2020", "A", "B", 2, 0, 1, 0, 2.0, 3.5, 4.0),
        ("01/08/2020", "C", "D", 1, 0, 0, 0, 2.0, 3.5, 4.0),
        ("08/08/2020", "B", "C", 3, 1, 0, 1, 2.0, 3.5, 4.0),
        ("08/08/2020", "D", "A", 0, 0, 0, 0, 2.0, 3.5, 4.0),
    ])


def test_tiebreak_points_then_gd_then_gf():
    g = build_table(_mini_league())
    r1 = g[g["round"] == 1].sort_values("pos")
    # A and C both 3 pts; A has GD +2, C +1
    assert r1["club"].tolist() == ["A", "C", "D", "B"]
    r2 = g[g["round"] == 2].sort_values("pos")
    # A 4 pts; B, C 3 pts with GD 0: B has GF 3, C GF 2; D 1 pt
    assert r2["club"].tolist() == ["A", "B", "C", "D"]
    assert r2["c_pts"].tolist() == [4, 3, 3, 1]


def test_tiebreak_falls_back_to_name():
    m = make_matches([("01/08/2020", "Zed", "Alf", 1, 1, 0, 0, 2.0, 3.5, 4.0)])
    r1 = build_table(m).sort_values("pos")
    assert r1["club"].tolist() == ["Alf", "Zed"]


def test_half_time_table_uses_half_time_scores():
    g = build_table(_mini_league(), half_time=True)
    r2 = g[g["round"] == 2].set_index("club")
    # HT: A 1-0 B, C 0-0 D, B 0-1 C, D 0-0 A
    assert r2.loc["A", "c_pts"] == 4
    assert r2.loc["C", "c_pts"] == 4
    assert r2.loc["B", "c_pts"] == 0
    assert r2.loc["D", "c_pts"] == 2
    assert r2.loc["A", "pos"] == 1  # A and C level on pts, GD and GF -> name


def test_adjustment_applies_from_its_date():
    adj = (Adjustment("A", -5, "2020-08-05", "test"),)
    g = build_table(_mini_league(), adjustments=adj).set_index(["club", "round"])
    assert g.loc[("A", 1), "c_pts"] == 3
    assert g.loc[("A", 2), "c_pts"] == 4 - 5
