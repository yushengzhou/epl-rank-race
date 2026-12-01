"""Rank of every EPL team after each team's k-th match (k = 1..38)."""
import sys

import pandas as pd

src, out = sys.argv[1], sys.argv[2]
m = pd.read_csv(src, encoding="utf-8-sig", usecols=["Date", "HomeTeam", "AwayTeam", "FTHG", "FTAG"])
m["Date"] = pd.to_datetime(m["Date"], dayfirst=True)
m = m.sort_values("Date")

rows = []
for _, r in m.iterrows():
    for team, opp, gf, ga, venue in [(r.HomeTeam, r.AwayTeam, r.FTHG, r.FTAG, "H"),
                                     (r.AwayTeam, r.HomeTeam, r.FTAG, r.FTHG, "A")]:
        pts = 3 if gf > ga else 1 if gf == ga else 0
        rows.append({"date": r.Date, "team": team, "opp": opp, "venue": venue, "gf": gf, "ga": ga, "pts": pts})
g = pd.DataFrame(rows).sort_values(["team", "date"])
g["round"] = g.groupby("team").cumcount() + 1
for c in ["pts", "gf", "ga"]:
    g["c_" + c] = g.groupby("team")[c].cumsum()
g["c_gd"] = g.c_gf - g.c_ga
# Premier League tiebreak: points, goal difference, goals scored (then name, for a stable order)
g = g.sort_values(["round", "c_pts", "c_gd", "c_gf", "team"], ascending=[True, False, False, False, True])
g["rank"] = g.groupby("round").cumcount() + 1
g.to_csv(out, index=False)
print(g[g["round"] == 38][["rank", "team", "c_pts", "c_gd"]].to_string(index=False))
