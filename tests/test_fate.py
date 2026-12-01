"""Fate band: no hindsight, sane probabilities."""

import numpy as np
import pandas as pd
import pytest
from scipy.optimize import check_grad

from epl_rank_race.config import SEASONS
from epl_rank_race.fate import _loss_grad, fate_by_cutoff, fit_ratings, predict

SIMS = 400


def _changed_future(m, idx):
    """Copy of ``m`` where match ``idx`` gets a different result and different odds."""
    m2 = m.copy()
    m2.loc[idx, ["hg", "ag"]] = [m.loc[idx, "ag"] + 3, m.loc[idx, "hg"]]
    m2.loc[idx, ["ph", "pd", "pa"]] = [0.05, 0.10, 0.85]
    return m2


def test_changing_a_future_result_does_not_change_earlier_probabilities(season_matches):
    s = SEASONS["2024-25"]
    m = season_matches["2024-25"]
    idx = 200
    changed_at = m.loc[idx, "kickoff"]
    until = m.loc[idx + 20, "kickoff"]
    kw = {"n_sims": SIMS, "until": until}
    a = fate_by_cutoff(m, s.cl_places, s.relegated, s.adjustments, **kw)
    b = fate_by_cutoff(_changed_future(m, idx), s.cl_places, s.relegated, s.adjustments, **kw)
    assert a.keys() == b.keys()
    before = [k for k in a if k < changed_at]
    after = [k for k in a if k >= changed_at]
    assert len(before) > 50 and after
    for k in before:
        assert a[k] == b[k], f"cut-off {k} changed"
    # sanity: the change is visible once the match has been played
    assert any(a[k] != b[k] for k in after)


def test_final_cutoff_is_certain_and_matches_table(season_matches):
    s = SEASONS["2024-25"]
    m = season_matches["2024-25"]
    last = m["kickoff"].max()
    out = fate_by_cutoff(m, s.cl_places, s.relegated, n_sims=SIMS)
    p_top, p_rel = out[last]
    assert {c for c, p in p_top.items() if p == 1.0} == {
        "Liverpool", "Arsenal", "Man City", "Chelsea", "Newcastle"
    }
    assert {c for c, p in p_rel.items() if p == 1.0} == {"Leicester", "Ipswich", "Southampton"}
    assert all(p in (0.0, 1.0) for p in [*p_top.values(), *p_rel.values()])


def test_probabilities_sum_to_places(season_matches):
    s = SEASONS["2022-23"]
    m = season_matches["2022-23"]
    out = fate_by_cutoff(m, s.cl_places, s.relegated, n_sims=SIMS, until=m["kickoff"].iloc[30])
    for p_top, p_rel in out.values():
        assert sum(p_top.values()) == pytest.approx(s.cl_places)
        assert sum(p_rel.values()) == pytest.approx(s.relegated)


def _design(m):
    teams = sorted(set(m["home"]))
    idx = {t: i for i, t in enumerate(teams)}
    hi, ai = m["home"].map(idx).to_numpy(), m["away"].map(idx).to_numpy()
    return teams, hi, ai, m[["ph", "pd", "pa"]].to_numpy()


def test_gradient_is_correct(season_matches):
    _, hi, ai, q = _design(season_matches["2024-25"])
    theta = np.random.default_rng(0).normal(size=22) * 0.3
    err = check_grad(
        lambda t: _loss_grad(t, hi, ai, q, 20)[0], lambda t: _loss_grad(t, hi, ai, q, 20)[1], theta
    )
    assert err < 1e-3


def test_ratings_reproduce_market_probabilities(season_matches):
    teams, hi, ai, q = _design(season_matches["2024-25"])
    theta = fit_ratings(hi, ai, q, 20)
    p = predict(theta, hi, ai, 20)
    assert np.abs(p - q).mean() < 0.05
    r = pd.Series(theta[:20], index=teams)
    assert r["Liverpool"] > r["Southampton"]


def test_deduction_enters_fate_band_only_from_its_date(season_matches):
    """Everton's 2023-24 deduction (17 Nov 2023) must not leak into earlier cut-offs."""
    s = SEASONS["2023-24"]
    m = season_matches["2023-24"]
    announced = pd.Timestamp("2023-11-17")
    until = pd.Timestamp("2023-12-03")
    with_adj = fate_by_cutoff(m, s.cl_places, s.relegated, s.adjustments, n_sims=SIMS, until=until)
    without = fate_by_cutoff(m, s.cl_places, s.relegated, (), n_sims=SIMS, until=until)
    before = [k for k in with_adj if k < announced]
    after = [k for k in with_adj if k >= announced]
    assert before and after
    for k in before:
        assert with_adj[k] == without[k], f"deduction visible at {k}"
    first = after[0]
    assert with_adj[first][1]["Everton"] > without[first][1]["Everton"]
