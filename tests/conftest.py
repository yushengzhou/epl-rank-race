import pandas as pd
import pytest

from epl_rank_race.config import SEASONS
from epl_rank_race.matches import load_matches, prepare


@pytest.fixture(scope="session")
def season_matches():
    return {label: load_matches(s) for label, s in SEASONS.items()}


def make_matches(rows):
    """Build a prepared match frame from (date, home, away, hg, ag, hthg, htag, oh, od, oa)."""
    raw = pd.DataFrame(
        [
            {
                "Date": d, "Time": "15:00", "HomeTeam": h, "AwayTeam": a,
                "FTHG": hg, "FTAG": ag, "HTHG": hh, "HTAG": ha,
                "HST": 5, "AST": 4, "HR": 0, "AR": 0,
                "AvgCH": oh, "AvgCD": od, "AvgCA": oa,
            }
            for d, h, a, hg, ag, hh, ha, oh, od, oa in rows
        ]
    )
    return prepare(raw)
