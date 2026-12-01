"""Load one season of matches into a tidy, chronologically ordered frame."""

from __future__ import annotations

import numpy as np
import pandas as pd

from .config import Season

COLUMNS = {
    "Date": "date",
    "Time": "time",
    "HomeTeam": "home",
    "AwayTeam": "away",
    "FTHG": "hg",
    "FTAG": "ag",
    "HTHG": "hthg",
    "HTAG": "htag",
    "HST": "hst",
    "AST": "ast",
    "HR": "hr",
    "AR": "ar",
    "AvgCH": "oh",
    "AvgCD": "od",
    "AvgCA": "oa",
}


def demargin(odds: np.ndarray) -> np.ndarray:
    """Turn decimal odds (n x 3, home/draw/away) into probabilities.

    Uses basic normalisation: implied probabilities 1/odds are divided by their
    sum, which removes the bookmaker margin proportionally.
    """
    implied = 1.0 / np.asarray(odds, dtype=float)
    return implied / implied.sum(axis=1, keepdims=True)


def load_matches(season: Season) -> pd.DataFrame:
    raw = pd.read_csv(season.raw_path, encoding="utf-8-sig")
    return prepare(raw)


def prepare(raw: pd.DataFrame) -> pd.DataFrame:
    """Rename, type and order the raw columns; add market probabilities.

    Ordering is by kick-off (date, time) then home team, so it never depends on
    results. ``kickoff`` is the cut-off key used by the fate band.
    """
    m = raw[list(COLUMNS)].rename(columns=COLUMNS).copy()
    m["date"] = pd.to_datetime(m["date"], dayfirst=True)
    m["time"] = m["time"].fillna("15:00")
    m["kickoff"] = pd.to_datetime(m["date"].dt.strftime("%Y-%m-%d") + " " + m["time"])
    m = m.sort_values(["kickoff", "home"]).reset_index(drop=True)
    p = demargin(m[["oh", "od", "oa"]].to_numpy())
    m["ph"], m["pd"], m["pa"] = p[:, 0], p[:, 1], p[:, 2]
    # expected points from market probabilities
    m["hxp"] = 3 * m["ph"] + m["pd"]
    m["axp"] = 3 * m["pa"] + m["pd"]
    for c in ["hg", "ag", "hthg", "htag", "hst", "ast", "hr", "ar"]:
        m[c] = m[c].astype(int)
    return m
