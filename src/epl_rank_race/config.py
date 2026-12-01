"""Season configuration and project paths.

Every season-specific rule used by the pipeline lives here, so it can be
checked in one place:

* ``cl_places``: number of Champions League places reached through the
  league table. Four in every season up to 2023-24; five in 2024-25, when
  England earned the extra "European performance spot".
* ``relegated``: number of clubs relegated (bottom three in all v1 seasons).
* ``adjustments``: points deductions (negative) or restorations (positive),
  applied to a club's table from ``date`` onwards. Only 2023-24 has any in
  the v1 range. The final totals are checked against the official table in
  ``tests/test_table.py``; the in-season dates are the announcement dates.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = ROOT / "data"
RAW_DIR = DATA_DIR / "raw"
CLUBS_CSV = DATA_DIR / "clubs.csv"
TURNING_POINTS_YAML = DATA_DIR / "turning_points.yaml"
CANDIDATES_DIR = ROOT / "candidates"
WEB_DATA_DIR = ROOT / "web" / "public" / "data"

SOURCE_URL = "https://www.football-data.co.uk/mmz4281/{code}/E0.csv"
SOURCE_NAME = "football-data.co.uk"
SOURCE_HOME = "https://www.football-data.co.uk/englandm.php"

# Background colour of the site; club display colours must be legible on it.
BACKGROUND = "#0E1420"


@dataclass(frozen=True)
class Adjustment:
    club: str  # football-data team name
    points: int  # negative = deduction, positive = points restored on appeal
    date: str  # ISO date the change took effect in the table
    note: str


@dataclass(frozen=True)
class Season:
    label: str  # "2024-25"
    code: str  # "2425", as used in football-data URLs
    cl_places: int = 4
    relegated: int = 3
    adjustments: tuple[Adjustment, ...] = field(default_factory=tuple)

    @property
    def raw_path(self) -> Path:
        return RAW_DIR / f"E0_{self.code}.csv"

    @property
    def url(self) -> str:
        return SOURCE_URL.format(code=self.code)


SEASONS: dict[str, Season] = {
    s.label: s
    for s in [
        Season("2019-20", "1920"),
        Season("2020-21", "2021"),
        Season("2021-22", "2122"),
        Season("2022-23", "2223"),
        Season(
            "2023-24",
            "2324",
            adjustments=(
                Adjustment("Everton", -10, "2023-11-17", "Deduction for breach of financial rules"),
                Adjustment("Everton", 4, "2024-02-26", "Deduction reduced from 10 to 6 on appeal"),
                Adjustment("Nott'm Forest", -4, "2024-03-18", "Deduction for breach of financial rules"),
                Adjustment("Everton", -2, "2024-04-08", "Second deduction for breach of financial rules"),
            ),
        ),
        Season("2024-25", "2425", cl_places=5),
    ]
}
