"""Automatic turning-point candidates, for hand curation.

Nothing here reaches the site directly: the maintainer reads
``candidates/<season>.csv``, picks the moments worth telling, and copies them
(with a one-line note and a source link) into ``data/turning_points.yaml``.

Kinds:

* ``win_streak`` / ``loss_streak``: four or more wins (losses) in a row;
  reported once, at the round the streak ended (or the last round).
* ``red_card``: the club had a player sent off.
* ``upset_loss``: lost although the market gave it P(win) >= 0.65.
* ``upset_win``: won although the market gave it P(win) <= 0.20.
* ``position_move``: one of the biggest single-round position changes of the
  season (|change| >= ``MOVE_MIN`` places, from round 2 on).
"""

from __future__ import annotations

import pandas as pd

STREAK_MIN = 4
UPSET_LOSS_P = 0.65
UPSET_WIN_P = 0.20
MOVE_MIN = 5

FIELDS = ["season", "club", "round", "date", "opponent", "venue", "score", "kind", "detail", "include"]


def _row(season, r, kind, detail):
    return {
        "season": season,
        "club": r["code"],
        "round": int(r["round"]),
        "date": r["date"].strftime("%Y-%m-%d"),
        "opponent": r["opp_code"],
        "venue": r["venue"],
        "score": f"{r['gf']}-{r['ga']}",
        "kind": kind,
        "detail": detail,
        "include": "",
    }


def find_candidates(g: pd.DataFrame, season: str) -> pd.DataFrame:
    """``g``: output of ``table.build_table`` with ``code`` and ``opp_code`` columns."""
    rows = []
    for _, d in g.sort_values(["club", "round"]).groupby("club"):
        d = d.reset_index(drop=True)
        # streaks
        run_kind, run_len = None, 0
        for i, r in d.iterrows():
            kind = {"W": "win_streak", "L": "loss_streak"}.get(r["res"])
            if kind == run_kind:
                run_len += 1
            else:
                if run_kind and run_len >= STREAK_MIN:
                    rows.append(_streak(season, d, i - 1, run_kind, run_len))
                run_kind, run_len = kind, 1 if kind else 0
        if run_kind and run_len >= STREAK_MIN:
            rows.append(_streak(season, d, len(d) - 1, run_kind, run_len))
        # per-match events
        prev_pos = None
        for _, r in d.iterrows():
            if r["red"] > 0:
                rows.append(_row(season, r, "red_card", f"{int(r['red'])} sent off"))
            if r["res"] == "L" and r["pwin"] >= UPSET_LOSS_P:
                rows.append(_row(season, r, "upset_loss", f"lost with market P(win) {r['pwin']:.2f}"))
            if r["res"] == "W" and r["pwin"] <= UPSET_WIN_P:
                rows.append(_row(season, r, "upset_win", f"won with market P(win) {r['pwin']:.2f}"))
            if prev_pos is not None and abs(r["pos"] - prev_pos) >= MOVE_MIN:
                rows.append(
                    _row(season, r, "position_move", f"{prev_pos} -> {int(r['pos'])}")
                )
            prev_pos = int(r["pos"])
    out = pd.DataFrame(rows, columns=FIELDS)
    return out.sort_values(["club", "round", "kind"]).reset_index(drop=True)


def _streak(season, d, end_i, kind, length):
    r = d.loc[end_i]
    start = int(d.loc[end_i - length + 1, "round"])
    return _row(season, r, kind, f"{length} in a row, rounds {start}-{int(r['round'])}")
