"""Download and cache the football-data.co.uk season files in ``data/raw/``.

Usage::

    uv run python -m epl_rank_race.download            # only missing files
    uv run python -m epl_rank_race.download --force    # re-download all
"""

from __future__ import annotations

import argparse
import urllib.request

from .config import RAW_DIR, SEASONS


def download(force: bool = False, seasons: list[str] | None = None) -> list[str]:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    fetched = []
    for label in seasons or list(SEASONS):
        season = SEASONS[label]
        if season.raw_path.exists() and not force:
            continue
        req = urllib.request.Request(season.url, headers={"User-Agent": "epl-rank-race"})
        with urllib.request.urlopen(req, timeout=60) as resp:
            body = resp.read()
        if not body.lstrip(b"\xef\xbb\xbf").startswith(b"Div,"):
            raise RuntimeError(f"Unexpected content for {label} from {season.url}")
        season.raw_path.write_bytes(body)
        fetched.append(label)
    return fetched


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--force", action="store_true", help="re-download files already cached")
    ap.add_argument("seasons", nargs="*", help="season labels, e.g. 2024-25 (default: all)")
    args = ap.parse_args()
    got = download(force=args.force, seasons=args.seasons or None)
    print("downloaded:", ", ".join(got) if got else "nothing (all cached)")


if __name__ == "__main__":
    main()
