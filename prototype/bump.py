"""Static bump chart: one team highlighted, the rest grey."""
import sys

import matplotlib.pyplot as plt
import pandas as pd

table, team, out = sys.argv[1], sys.argv[2], sys.argv[3]
g = pd.read_csv(table)
N = g["round"].max()
HL, GREY, INK = "#C8102E", "#CFCFCF", "#222222"

fig, ax = plt.subplots(figsize=(12, 7.2), dpi=200)
# faint zone bands: Champions League (top 5 in 2024-25) and relegation (bottom 3)
ax.axhspan(0.5, 5.5, color="#EEF3FA", zorder=0)
ax.axhspan(17.5, 20.5, color="#FBEFEF", zorder=0)
ax.text(N + 6.2, 3, "Champions League", fontsize=7, color="#6A86AD", va="center", ha="center", rotation=270)
ax.text(N + 6.2, 19, "Relegated", fontsize=7, color="#B07070", va="center", ha="center", rotation=270)

for t, d in g.groupby("team"):
    if t == team:
        continue
    ax.plot(d["round"], d["rank"], color=GREY, lw=1.2, zorder=1, solid_capstyle="round")
    end = d[d["round"] == N]["rank"].iloc[0]
    ax.text(N + 0.4, end, t, va="center", fontsize=7.5, color="#9A9A9A")

d = g[g.team == team]
ax.plot(d["round"], d["rank"], color=HL, lw=3.2, zorder=3, solid_capstyle="round")
ax.scatter(d["round"], d["rank"], color=HL, s=14, zorder=4)
end = d[d["round"] == N]["rank"].iloc[0]
ax.text(N + 0.4, end, team, va="center", fontsize=9, color=HL, weight="bold")

ax.set_ylim(20.6, 0.4)
ax.set_xlim(0.5, N + 0.3)
ax.set_yticks(range(1, 21))
ax.set_xticks([1] + list(range(5, N + 1, 5)) + [N])
ax.tick_params(length=0, labelsize=8, colors="#666666")
ax.set_xlabel("Matches played", fontsize=9, color="#666666")
ax.set_ylabel("League position", fontsize=9, color="#666666")
for s in ax.spines.values():
    s.set_visible(False)

fig.text(0.06, 0.965, f"{team}: months in third place, then a slide to seventh in the final weeks",
         fontsize=15, weight="bold", color=INK, ha="left")
fig.text(0.06, 0.925, "Premier League 2024–25, position of every club after each match played. "
         "Data: football-data.co.uk", fontsize=9, color="#666666", ha="left")
fig.subplots_adjust(left=0.06, right=0.86, top=0.89, bottom=0.08)
fig.savefig(out)
print(out)
