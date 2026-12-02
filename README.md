# epl-rank-race

Where every Premier League club stood after each match, against where the market expected it to be.
One page per season (2019-20 to 2024-25): pick a club to see its actual position, its market-expected
position, and its chances of a Champions League place or relegation as they looked at the time.

![Nottingham Forest, 2024-25: actual position (solid) against market expectation (dashed)](docs/figure.png)

Site: https://yushengzhou.github.io/epl-rank-race/

By [@yushengzhou](https://github.com/yushengzhou)

## Data sources

- [football-data.co.uk](https://www.football-data.co.uk/): match results, half-time scores, shots and
  closing average odds. Odds are used only as a measure of market expectation.
- Wikipedia season pages (e.g. [2024-25 Premier League](https://en.wikipedia.org/wiki/2024%E2%80%9325_Premier_League)):
  official final tables, used in tests to check the computed tables.

License: MIT (code). Data belongs to its sources listed above.

## Rebuild

```sh
uv run python -m epl_rank_race.build                  # data -> web/public/data/ (about 1 min)
cd web && npm ci && npm run build                     # site -> web/dist/
npm run preview                                       # http://localhost:4173/
```
