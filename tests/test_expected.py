"""Odds de-margining and expected points."""

import csv

import numpy as np
import pytest

from epl_rank_race.config import SEASONS
from epl_rank_race.matches import demargin
from epl_rank_race.table import build_table


def test_demargin_sums_to_one_and_keeps_ratios():
    odds = np.array([[2.0, 3.4, 4.0], [1.25, 6.5, 12.0]])
    p = demargin(odds)
    assert np.allclose(p.sum(axis=1), 1.0)
    implied = 1 / odds
    assert np.allclose(p[:, 0] / p[:, 2], implied[:, 0] / implied[:, 2])


def test_demargin_fair_odds_unchanged():
    p = demargin(np.array([[2.0, 4.0, 4.0]]))
    assert np.allclose(p, [[0.5, 0.25, 0.25]])


@pytest.mark.parametrize("label", list(SEASONS))
def test_expected_points_per_match_between_2_and_3(label, season_matches):
    m = season_matches[label]
    total = m["hxp"] + m["axp"]
    assert (total >= 2).all() and (total <= 3).all()
    assert np.allclose(total, 3 - m["pd"])


def _manual_xpts(label, team):
    """Independent re-computation straight from the raw CSV, without the pipeline."""
    total = 0.0
    with open(SEASONS[label].raw_path, encoding="utf-8-sig") as f:
        for r in csv.DictReader(f):
            if team not in (r["HomeTeam"], r["AwayTeam"]):
                continue
            ih, idr, ia = (1 / float(r[k]) for k in ("AvgCH", "AvgCD", "AvgCA"))
            s = ih + idr + ia
            win = (ih if r["HomeTeam"] == team else ia) / s
            total += 3 * win + idr / s
    return total


@pytest.mark.parametrize(
    ("label", "team"),
    [("2024-25", "Nott'm Forest"), ("2023-24", "Arsenal"), ("2019-20", "Norwich")],
)
def test_season_xpts_within_one_of_manual_check(label, team, season_matches):
    g = build_table(season_matches[label])
    got = g[(g["club"] == team) & (g["round"] == 38)]["c_xp"].item()
    assert abs(got - _manual_xpts(label, team)) <= 1


def test_forest_2425_matches_prototype_figure(season_matches):
    # The prototype (prototype/mock_dashboard.py) reported 49.2 xPts for Forest in 2024-25.
    g = build_table(season_matches["2024-25"])
    got = g[(g["club"] == "Nott'm Forest") & (g["round"] == 38)]["c_xp"].item()
    assert abs(got - 49.2) <= 1
