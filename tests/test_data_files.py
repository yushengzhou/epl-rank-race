"""Hand-made data files and the built site data."""

import json
import re

import pandas as pd
import pytest

from epl_rank_race import config
from epl_rank_race.build import load_clubs, load_turning_points, season_payload
from epl_rank_race.colours import contrast


def test_clubs_cover_every_team_with_unique_codes(season_matches):
    clubs = load_clubs()
    teams = set().union(*(set(m["home"]) for m in season_matches.values()))
    assert teams <= set(clubs.index)
    assert clubs["code"].is_unique
    assert clubs["code"].str.fullmatch(r"[A-Z]{3}").all()


def test_club_display_colours_are_legible_on_the_page():
    clubs = load_clubs()
    for code, colour in zip(clubs["code"], clubs["display"], strict=True):
        assert re.fullmatch(r"#[0-9A-F]{6}", colour)
        assert contrast(colour, config.BACKGROUND) >= 3.0, code
    changed = clubs[clubs["primary"] != clubs["display"]]
    assert changed["note"].str.len().gt(0).all(), "every colour adjustment must be explained"


def test_turning_points_file_parses():
    assert isinstance(load_turning_points(), list)


def test_turning_point_validation(tmp_path):
    p = tmp_path / "tp.yaml"
    p.write_text('points:\n  - {season: "2024-25", club: NFO, round: 3, note: x}\n')
    with pytest.raises(ValueError, match="source"):
        load_turning_points(p)


@pytest.mark.parametrize("label", list(config.SEASONS))
def test_built_json_small_and_complete(label):
    path = config.WEB_DATA_DIR / f"{label}.json"
    assert path.stat().st_size < 300 * 1024
    d = json.loads(path.read_text())
    assert d["season"] == label and d["rounds"] == 38 and len(d["clubs"]) == 20
    assert d["cl_places"] == config.SEASONS[label].cl_places
    for c in d["clubs"]:
        for k in ["pos", "pts", "xpts", "xpos", "ht_pos", "opp", "gf", "p_top", "p_rel"]:
            assert len(c[k]) == 38, k
    assert [c["pos"][-1] for c in d["clubs"]] == list(range(1, 21))


def test_payload_only_includes_curated_turning_points(season_matches):
    s = config.SEASONS["2019-20"]
    tp = [
        {"season": "2019-20", "club": "LIV", "round": 2, "note": "n", "source": "https://x"},
        {"season": "2020-21", "club": "LIV", "round": 2, "note": "n", "source": "https://x"},
    ]
    payload, cands = season_payload(s, load_clubs(), tp, n_sims=50, m=season_matches["2019-20"])
    assert payload["turning_points"] == [tp[0]]
    assert isinstance(cands, pd.DataFrame) and len(cands) > 0
