"""Build the site data: ``web/public/data/<season>.json`` and ``candidates/<season>.csv``.

Usage::

    uv run python -m epl_rank_race.build                 # all seasons, 10,000 simulations
    uv run python -m epl_rank_race.build 2024-25         # one season
    uv run python -m epl_rank_race.build --sims 2000     # quicker, noisier fate band

The full build (six seasons, about 215 cut-offs each, 10,000 simulated seasons
per cut-off) takes about 50 s on an Apple M2 laptop; output is deterministic
(fixed seeds), so re-running it without new data changes no files.
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import pandas as pd
import yaml

from . import config
from .candidates import find_candidates
from .colours import ink_for
from .config import SEASONS, Season
from .fate import fate_by_cutoff
from .matches import load_matches
from .table import build_table

REQUIRED_TP = ("season", "club", "round", "note", "source")


def load_clubs(path: Path = config.CLUBS_CSV) -> pd.DataFrame:
    return pd.read_csv(path, keep_default_na=False).set_index("name")


def load_turning_points(path: Path = config.TURNING_POINTS_YAML) -> list[dict]:
    doc = yaml.safe_load(path.read_text()) or {}
    points = doc.get("points") or []
    for i, p in enumerate(points):
        missing = [k for k in REQUIRED_TP if not p.get(k)]
        if missing:
            raise ValueError(f"turning_points.yaml entry {i}: missing {missing}")
        if not str(p["source"]).startswith(("http://", "https://")):
            raise ValueError(f"turning_points.yaml entry {i}: source must be a URL")
    return points


def season_payload(
    season: Season,
    clubs: pd.DataFrame,
    turning_points: list[dict],
    n_sims: int = 10_000,
    m: pd.DataFrame | None = None,
) -> tuple[dict, pd.DataFrame]:
    """Return (JSON-ready dict, candidates frame) for one season."""
    if m is None:
        m = load_matches(season)
    ft = build_table(m, adjustments=season.adjustments)
    ht = build_table(m, half_time=True)
    fate = fate_by_cutoff(m, season.cl_places, season.relegated, season.adjustments, n_sims=n_sims)

    code = clubs["code"].to_dict()
    unknown = sorted(set(ft["club"]) - set(code))
    if unknown:
        raise ValueError(f"clubs missing from data/clubs.csv: {unknown}")
    ft["code"] = ft["club"].map(code)
    ft["opp_code"] = ft["opp"].map(code)
    ht = ht.set_index(["club", "round"])

    out_clubs = []
    for club, d in ft.groupby("club"):
        d = d.sort_values("round")
        h = ht.loc[club].sort_index()
        row = clubs.loc[club]
        out_clubs.append(
            {
                "code": row["code"],
                "name": row["full_name"],
                "color": row["display"],
                "ink": ink_for(row["display"]),
                "pos": d["pos"].tolist(),
                "pts": d["c_pts"].tolist(),
                "gd": d["c_gd"].tolist(),
                "xpts": [round(x, 2) for x in d["c_xp"]],
                "adj": d["adj"].astype(int).tolist(),
                "xpos": d["xpos"].tolist(),
                "ht_pos": h["pos"].tolist(),
                "ht_pts": h["c_pts"].tolist(),
                "date": d["date"].dt.strftime("%Y-%m-%d").tolist(),
                "opp": d["opp_code"].tolist(),
                "venue": "".join(d["venue"]),
                "gf": d["gf"].tolist(),
                "ga": d["ga"].tolist(),
                "ht_gf": h["gf"].tolist(),
                "ht_ga": h["ga"].tolist(),
                "sot": d["sot"].tolist(),
                "pwin": [round(x, 3) for x in d["pwin"]],
                "pdraw": [round(x, 3) for x in d["pdraw"]],
                "p_top": [round(fate[k][0][club], 3) for k in d["kickoff"]],
                "p_rel": [round(fate[k][1][club], 3) for k in d["kickoff"]],
                # "1" certain / "0" impossible by points arithmetic / "-" open
                "top_state": "".join(fate[k][2][club] for k in d["kickoff"]),
                "rel_state": "".join(fate[k][3][club] for k in d["kickoff"]),
            }
        )
    out_clubs.sort(key=lambda c: c["pos"][-1])

    codes = {c["code"] for c in out_clubs}
    tps = []
    for p in turning_points:
        if p["season"] != season.label:
            continue
        if p["club"] not in codes:
            raise ValueError(f"turning point club {p['club']} not in {season.label}")
        if not 1 <= int(p["round"]) <= int(ft["round"].max()):
            raise ValueError(f"turning point round out of range: {p}")
        tps.append({k: p[k] for k in REQUIRED_TP} | {"round": int(p["round"])})

    payload = {
        "season": season.label,
        "rounds": int(ft["round"].max()),
        "cl_places": season.cl_places,
        "relegated": season.relegated,
        "n_sims": n_sims,
        "adjustments": [
            {"club": code[a.club], "points": a.points, "date": a.date, "note": a.note}
            for a in season.adjustments
        ],
        "source": {"name": config.SOURCE_NAME, "url": config.SOURCE_HOME},
        "clubs": out_clubs,
        "turning_points": tps,
    }
    cands = find_candidates(ft, season.label)
    return payload, cands


def build(labels: list[str] | None = None, n_sims: int = 10_000) -> dict[str, float]:
    clubs = load_clubs()
    tps = load_turning_points()
    config.WEB_DATA_DIR.mkdir(parents=True, exist_ok=True)
    config.CANDIDATES_DIR.mkdir(parents=True, exist_ok=True)
    timings = {}
    for label in labels or list(SEASONS):
        t0 = time.perf_counter()
        payload, cands = season_payload(SEASONS[label], clubs, tps, n_sims=n_sims)
        path = config.WEB_DATA_DIR / f"{label}.json"
        path.write_text(json.dumps(payload, separators=(",", ":")))
        cands.to_csv(config.CANDIDATES_DIR / f"{label}.csv", index=False)
        timings[label] = time.perf_counter() - t0
        print(f"{label}: {path.stat().st_size / 1024:.0f} KB, {len(cands)} candidates, "
              f"{timings[label]:.1f} s")
    index = {
        "seasons": sorted(
            (p.stem for p in config.WEB_DATA_DIR.glob("*.json") if p.stem in SEASONS),
            reverse=True,
        )
    }
    (config.WEB_DATA_DIR / "index.json").write_text(json.dumps(index))
    return timings


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("seasons", nargs="*", help="season labels, e.g. 2024-25 (default: all)")
    ap.add_argument("--sims", type=int, default=10_000, help="simulated seasons per cut-off")
    args = ap.parse_args()
    t0 = time.perf_counter()
    build(args.seasons or None, n_sims=args.sims)
    print(f"total: {time.perf_counter() - t0:.1f} s")


if __name__ == "__main__":
    main()
