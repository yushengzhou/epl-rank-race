"""Fate band: chance of a Champions League place / relegation, with no hindsight.

At each cut-off (a kick-off time), only matches that kicked off at or before
the cut-off are used:

1. Fit team ratings to the market probabilities (closing odds, margin removed)
   of the matches already played. Model: ordered logit with a home advantage,
   ``d = home_adv + r[home] - r[away]``,
   ``P(home win) = sigmoid(d - c)``, ``P(away win) = sigmoid(-d - c)``,
   draw takes the rest. Ratings get a small ridge penalty so that the first
   weeks, with one or two matches per club, stay sensible.
2. Predict every remaining fixture from those ratings (the remaining matches'
   own odds are never read: they did not exist yet at the cut-off).
3. Simulate the rest of the season ``n_sims`` times from the current table
   (points, including any deduction already in force, and goal difference).
   Ties on points are broken by current goal difference, then current goals
   scored, then at random (goals in the simulated matches are not modelled).

The random numbers for a cut-off are seeded from (seed, cut-off index) and the
number of remaining fixtures, none of which depend on results, so changing a
later result cannot change an earlier probability.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
from scipy.optimize import minimize
from scipy.special import expit

from .config import Adjustment
from .table import adjustment_at

RIDGE = 0.5
EPS = 1e-12


def _probs(theta: np.ndarray, hi: np.ndarray, ai: np.ndarray, n_teams: int):
    r = theta[:n_teams]
    h, c = theta[n_teams], np.exp(theta[n_teams + 1])
    d = h + r[hi] - r[ai]
    a = expit(d - c)
    b = expit(-d - c)
    return a, b, np.clip(1.0 - a - b, EPS, 1.0), d, c


def _loss_grad(theta, hi, ai, q, n_teams):
    a, b, pdw, _, c = _probs(theta, hi, ai, n_teams)
    a = np.clip(a, EPS, 1.0)
    b = np.clip(b, EPS, 1.0)
    qh, qd, qa = q[:, 0], q[:, 1], q[:, 2]
    r = theta[:n_teams]
    loss = -(qh * np.log(a) + qd * np.log(pdw) + qa * np.log(b)).sum() + RIDGE * (r**2).sum()
    da, db = a * (1 - a), b * (1 - b)
    dd = -qh * (1 - a) + qa * (1 - b) - qd / pdw * (-da + db)
    dc = qh * (1 - a) + qa * (1 - b) - qd / pdw * (da + db)
    grad = np.zeros_like(theta)
    np.add.at(grad, hi, dd)
    np.add.at(grad, ai, -dd)
    grad[:n_teams] += 2 * RIDGE * r
    grad[n_teams] = dd.sum()
    grad[n_teams + 1] = dc.sum() * c
    return loss, grad


def fit_ratings(hi, ai, q, n_teams, theta0=None) -> np.ndarray:
    """Fit ordered-logit ratings to market probabilities ``q`` (n x 3)."""
    if theta0 is None:
        theta0 = np.zeros(n_teams + 2)
        theta0[n_teams] = 0.3
        theta0[n_teams + 1] = np.log(0.6)
    res = minimize(
        _loss_grad, theta0, args=(hi, ai, q, n_teams), jac=True, method="L-BFGS-B",
        options={"maxiter": 500},
    )
    return res.x


def predict(theta, hi, ai, n_teams) -> np.ndarray:
    a, b, pdw, _, _ = _probs(theta, hi, ai, n_teams)
    p = np.column_stack([a, pdw, b])
    return p / p.sum(axis=1, keepdims=True)


def fate_by_cutoff(
    m: pd.DataFrame,
    cl_places: int,
    relegated: int,
    adjustments: tuple[Adjustment, ...] = (),
    n_sims: int = 10_000,
    seed: int = 2019,
    until: pd.Timestamp | None = None,
) -> dict[pd.Timestamp, tuple[dict[str, float], dict[str, float]]]:
    """P(top ``cl_places``) and P(bottom ``relegated``) per club at each cut-off.

    Returns {kickoff: ({club: p_top}, {club: p_rel}, {club: top_state}, {club: rel_state})},
    states as in ``settled``, for every distinct
    kick-off time in ``m`` (``m`` must come from ``matches.prepare``), or only
    those up to ``until`` if given.
    """
    teams = sorted(set(m["home"]) | set(m["away"]))
    n = len(teams)
    idx = {t: i for i, t in enumerate(teams)}
    hi_all = m["home"].map(idx).to_numpy()
    ai_all = m["away"].map(idx).to_numpy()
    q_all = m[["ph", "pd", "pa"]].to_numpy()
    hg, ag = m["hg"].to_numpy(), m["ag"].to_numpy()
    kick = m["kickoff"].to_numpy()

    out = {}
    theta = None
    for ci, cut in enumerate(np.unique(kick)):
        if until is not None and pd.Timestamp(cut) > until:
            break
        done = kick <= cut
        rest = ~done
        theta = fit_ratings(hi_all[done], ai_all[done], q_all[done], n, theta0=theta)

        pts = np.zeros(n)
        gd = np.zeros(n)
        gf = np.zeros(n)
        h, a = hg[done], ag[done]
        np.add.at(pts, hi_all[done], 3 * (h > a) + (h == a))
        np.add.at(pts, ai_all[done], 3 * (a > h) + (h == a))
        np.add.at(gd, hi_all[done], h - a)
        np.add.at(gd, ai_all[done], a - h)
        np.add.at(gf, hi_all[done], h)
        np.add.at(gf, ai_all[done], a)
        when = pd.Timestamp(cut)
        pts += np.array([adjustment_at(adjustments, t, when) for t in teams])

        rng = np.random.default_rng([seed, ci])
        tot = np.tile(pts, (n_sims, 1))
        n_rest = int(rest.sum())
        if n_rest:
            p = predict(theta, hi_all[rest], ai_all[rest], n)
            u = rng.random((n_sims, n_rest))
            hw = u < p[:, 0]
            aw = u >= p[:, 0] + p[:, 1]
            dr = ~(hw | aw)
            hp = (3 * hw + dr).astype(float)
            ap = (3 * aw + dr).astype(float)
            onehot_h = np.eye(n)[hi_all[rest]]
            onehot_a = np.eye(n)[ai_all[rest]]
            tot += hp @ onehot_h + ap @ onehot_a
        # tiebreak: points, then current goal difference, then current goals scored, then random
        key = tot * 1e6 + (gd + 500) * 1e3 + gf + rng.random((n_sims, n)) * 0.5
        rank = (-key).argsort(axis=1).argsort(axis=1) + 1
        p_top = (rank <= cl_places).mean(axis=0)
        p_rel = (rank > n - relegated).mean(axis=0)
        # what is already settled by arithmetic alone (points only, strict inequalities)
        left = np.zeros(n)
        np.add.at(left, hi_all[rest], 1)
        np.add.at(left, ai_all[rest], 1)
        top_state, rel_state = settled(
            pts, pts + 3 * left, cl_places, relegated, key=gd * 1000 + gf, finished=left == 0
        )
        out[pd.Timestamp(cut)] = (
            dict(zip(teams, p_top.tolist(), strict=True)),
            dict(zip(teams, p_rel.tolist(), strict=True)),
            dict(zip(teams, top_state, strict=True)),
            dict(zip(teams, rel_state, strict=True)),
        )
    return out


def settled(
    lo: np.ndarray,
    hi: np.ndarray,
    cl_places: int,
    relegated: int,
    key: np.ndarray | None = None,
    finished: np.ndarray | None = None,
) -> tuple[list[str], list[str]]:
    """Per club: "1" if certain, "0" if impossible, "-" if still open, by arithmetic.

    ``lo``/``hi`` are each club's current and maximum possible points. A tie on
    points counts as undecided, unless both clubs have finished their season;
    then ``key`` (goal difference, then goals scored) decides it.
    """
    n = len(lo)
    key = np.zeros(n) if key is None else key
    finished = np.zeros(n, dtype=bool) if finished is None else finished

    def above(j, i):  # j finishes above i whatever happens
        if lo[j] > hi[i]:
            return True
        return bool(finished[i] and finished[j] and lo[j] == lo[i] and key[j] > key[i])

    top, rel = [], []
    for i in range(n):
        others = [j for j in range(n) if j != i]
        surely_above = sum(above(j, i) for j in others)
        could_reach = sum(not above(i, j) for j in others)
        surely_below = sum(above(i, j) for j in others)
        could_drop = sum(not above(j, i) for j in others)
        top.append("0" if surely_above >= cl_places else "1" if could_reach < cl_places else "-")
        rel.append("0" if surely_below >= relegated else "1" if could_drop < relegated else "-")
    return top, rel
