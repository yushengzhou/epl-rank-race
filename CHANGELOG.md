# Changelog

All notable changes to this project are documented here.
Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), versions: [SemVer](https://semver.org/).

## [Unreleased]

### Added

- Season page (2019-20 to 2024-25): each club's position after every match, with its market-expected position as a dashed line (#2).
- Club card: final position, points, market-expected points, difference from expectation, goal difference, best/worst position, shots on target scored, and a W/D/L form strip (#2).
- Chances strip: Champions League place and relegation chances after each match, from a 10,000-run simulation that uses only matches already played (#2).
- Views: Position, Points, and "If games ended at half-time" (#2).
- Compare up to 3 clubs, season picker, and shareable links via the URL (e.g. `#season=2024-25&clubs=NFO`) (#2).
- Points deductions (Everton and Nottingham Forest, 2023-24) applied from their announcement dates and noted on the card (#2).
- Curated turning points from `data/turning_points.yaml`, shown as markers on the line (#2).
- Keyboard navigation and a phone layout (375 px and up) (#2).
- Python pipeline `uv run python -m epl_rank_race.build` that downloads football-data.co.uk results and odds and writes the site data (#2).
- GitHub Pages deploy on push to main, and web CI with Playwright smoke tests (#2).
