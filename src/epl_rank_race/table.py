"""League table after each club's k-th match ("round" k).

Ranking follows the Premier League order: points, goal difference, goals
scored; remaining ties are broken by club name so the order is stable (no tie
on all three survives to the final table in any v1 season, see tests).
"""

from __future__ import annotations

import pandas as pd

from .config import Adjustment


def club_matches(m: pd.DataFrame, half_time: bool = False) -> pd.DataFrame:
    """One row per club per match, in chronological order, with ``round``."""
    hg, ag = ("hthg", "htag") if half_time else ("hg", "ag")
    common = ["kickoff", "date"]
    home = pd.DataFrame(
        {
            "match": m.index,
            **{c: m[c] for c in common},
            "club": m["home"],
            "opp": m["away"],
            "venue": "H",
            "gf": m[hg],
            "ga": m[ag],
            "sot": m["hst"],
            "red": m["hr"],
            "opp_red": m["ar"],
            "pwin": m["ph"],
            "pdraw": m["pd"],
            "ploss": m["pa"],
            "xp": m["hxp"],
        }
    )
    away = pd.DataFrame(
        {
            "match": m.index,
            **{c: m[c] for c in common},
            "club": m["away"],
            "opp": m["home"],
            "venue": "A",
            "gf": m[ag],
            "ga": m[hg],
            "sot": m["ast"],
            "red": m["ar"],
            "opp_red": m["hr"],
            "pwin": m["pa"],
            "pdraw": m["pd"],
            "ploss": m["ph"],
            "xp": m["axp"],
        }
    )
    g = pd.concat([home, away], ignore_index=True)
    g = g.sort_values(["club", "kickoff", "match"]).reset_index(drop=True)
    g["round"] = g.groupby("club").cumcount() + 1
    g["pts"] = (3 * (g["gf"] > g["ga"]) + (g["gf"] == g["ga"])).astype(int)
    g["res"] = g["pts"].map({3: "W", 1: "D", 0: "L"})
    return g


def adjustment_at(adjustments: tuple[Adjustment, ...], club: str, when: pd.Timestamp) -> int:
    """Total points adjustment in force for ``club`` on date ``when``."""
    return sum(
        a.points for a in adjustments if a.club == club and pd.Timestamp(a.date) <= when.normalize()
    )


def build_table(
    m: pd.DataFrame,
    half_time: bool = False,
    adjustments: tuple[Adjustment, ...] = (),
) -> pd.DataFrame:
    """Cumulative standings for every club after each of its matches.

    Returns one row per (club, round) with cumulative points (``c_pts``, after
    any points adjustment in force on that match date), ``c_gd``, ``c_gf``,
    ``c_xp`` (market-expected points, with the same adjustments as ``c_pts``;
    ``c_xp_pitch`` without them) and the ranks ``pos`` and ``xpos``.
    """
    g = club_matches(m, half_time=half_time)
    for c in ["pts", "gf", "ga", "xp", "sot"]:
        g["c_" + c] = g.groupby("club")[c].cumsum()
    g["c_gd"] = g["c_gf"] - g["c_ga"]
    if adjustments:
        g["adj"] = [adjustment_at(adjustments, c, d) for c, d in zip(g["club"], g["date"], strict=True)]
        g["c_pts"] = g["c_pts"] + g["adj"]
    else:
        g["adj"] = 0
    # expected points carry the same deductions, so actual minus expected is
    # always the on-pitch over- or under-performance
    g["c_xp_pitch"] = g["c_xp"]
    g["c_xp"] = g["c_xp"] + g["adj"]
    g = rank_rounds(g)
    return g.sort_values(["club", "round"]).reset_index(drop=True)


def rank_rounds(g: pd.DataFrame) -> pd.DataFrame:
    g = g.sort_values(
        ["round", "c_pts", "c_gd", "c_gf", "club"], ascending=[True, False, False, False, True]
    )
    g["pos"] = g.groupby("round").cumcount() + 1
    g = g.sort_values(["round", "c_xp", "club"], ascending=[True, False, True])
    g["xpos"] = g.groupby("round").cumcount() + 1
    return g


def final_table(g: pd.DataFrame) -> pd.DataFrame:
    last = g[g["round"] == g["round"].max()]
    cols = ["pos", "club", "c_pts", "c_gd", "c_gf"]
    return last.sort_values("pos")[cols].reset_index(drop=True)
