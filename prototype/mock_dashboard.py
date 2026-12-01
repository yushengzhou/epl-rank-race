"""Static mock of the v1 dashboard look (dark, data-dense) for one highlighted team.
Usage: python mock_dashboard.py <season E0.csv> <team> <code> <hex colour> <out.png>"""
import sys

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from matplotlib.patches import FancyBboxPatch

src, TEAM, CODE, COL, out = sys.argv[1:6]
rng = np.random.default_rng(1)
m = pd.read_csv(src, encoding="utf-8-sig")
m["Date"] = pd.to_datetime(m["Date"], dayfirst=True)
m = m.sort_values(["Date", "HomeTeam"]).reset_index(drop=True)
p = 1 / m[["AvgCH", "AvgCD", "AvgCA"]].to_numpy()
p = p / p.sum(1, keepdims=True)           # remove the bookmaker margin
teams = sorted(set(m.HomeTeam))
ti = {t: i for i, t in enumerate(teams)}
hi, ai = m.HomeTeam.map(ti).to_numpy(), m.AwayTeam.map(ti).to_numpy()

# per-team long table: actual and expected cumulative points
rows = []
for k, r in m.iterrows():
    for t, gf, ga, sot, xp, venue in [(r.HomeTeam, r.FTHG, r.FTAG, r.HST, 3*p[k,0]+p[k,1], "H"),
                                      (r.AwayTeam, r.FTAG, r.FTHG, r.AST, 3*p[k,2]+p[k,1], "A")]:
        rows.append({"i": k, "team": t, "gf": gf, "ga": ga, "sot": sot, "xp": xp,
                         "pts": 3 if gf > ga else 1 if gf == ga else 0})
g = pd.DataFrame(rows).sort_values(["team", "i"])
g["round"] = g.groupby("team").cumcount() + 1
for c in ["pts", "gf", "ga", "xp"]:
    g["c_" + c] = g.groupby("team")[c].cumsum()
g["c_gd"] = g.c_gf - g.c_ga
g = g.sort_values(["round", "c_pts", "c_gd", "c_gf", "team"], ascending=[True, False, False, False, True])
g["rank"] = g.groupby("round").cumcount() + 1
g["xrank"] = g.groupby("round")["c_xp"].rank(ascending=False, method="first").astype(int)
N = int(g["round"].max())
me = g[g.team == TEAM].sort_values("round")

# fate band: P(top 5) and P(bottom 3) after each of TEAM's matches, 10k simulations of the rest
S = 10000
def fate(cut):
    done = np.arange(len(m)) <= cut
    pts = np.zeros(len(teams))
    for k in np.where(done)[0]:
        h, a = m.FTHG[k], m.FTAG[k]
        pts[hi[k]] += 3 if h > a else 1 if h == a else 0
        pts[ai[k]] += 3 if a > h else 1 if h == a else 0
    rest = np.where(~done)[0]
    tot = np.tile(pts, (S, 1))
    if len(rest):
        u = rng.random((S, len(rest)))
        hw = u < p[rest, 0]; dr = (~hw) & (u < p[rest, 0] + p[rest, 1]); aw = ~(hw | dr)
        np.add.at(tot.T, hi[rest], (3*hw + dr).T)
        np.add.at(tot.T, ai[rest], (3*aw + dr).T)
    tot = tot + rng.random(tot.shape) * 1e-3       # random tiebreak (GD not simulated)
    rank = (-tot).argsort(1).argsort(1)[:, ti[TEAM]] + 1
    return (rank <= 5).mean(), (rank >= 18).mean()
pf = np.array([fate(i) for i in me.i])

# ---------- drawing ----------
BG, PANEL, GRID, TXT, MUT = "#0E1420", "#161E2E", "#232D42", "#E6EAF2", "#7D879C"
GREEN, AMBER, RED = "#3DDC97", "#9AA3B5", "#FF5A6E"
plt.rcParams["font.family"] = "Avenir Next"
fig = plt.figure(figsize=(16, 9), dpi=150, facecolor=BG)

ax = fig.add_axes([0.045, 0.30, 0.66, 0.56], facecolor=BG)
ax.axhspan(0.5, 5.5, color="#1A2A44", zorder=0)
ax.axhspan(17.5, 20.5, color="#3A1A24", zorder=0)
for t, d in g.groupby("team"):
    if t != TEAM:
        ax.plot(d["round"], d["rank"], color="#3A4560", lw=1.1, zorder=1)
ax.plot(me["round"], me["xrank"], color=COL, lw=1.6, ls=(0, (3, 2.5)), alpha=.8, zorder=2)
for w, a in [(9, .08), (6, .15)]:  # soft glow
    ax.plot(me["round"], me["rank"], color=COL, lw=w, alpha=a, zorder=3, solid_capstyle="round")
ax.plot(me["round"], me["rank"], color=COL, lw=2.8, zorder=4, solid_capstyle="round")
ax.scatter(me["round"], me["rank"], s=12, color="white", zorder=5, lw=0)
ax.text(N + .6, me["rank"].iloc[-1], "actual", color=COL, fontsize=9, va="center", weight="bold")
ax.text(N + .6, me["xrank"].iloc[-1], "expected", color=COL, fontsize=9, va="center", alpha=.8)
ax.set_ylim(20.6, .4); ax.set_xlim(.5, N + .5)
ax.set_yticks(range(1, 21)); ax.set_xticks([1, 10, 19, 28, 38])
ax.tick_params(colors=MUT, labelsize=8.5, length=0)
ax.grid(axis="y", color=GRID, lw=.6)
for s in ax.spines.values(): s.set_visible(False)
ax.text(.4, .95, "CHAMPIONS LEAGUE", transform=ax.get_yaxis_transform(), color="#6F93C8", fontsize=7, va="top")
ax.text(.4, 20.3, "RELEGATION", transform=ax.get_yaxis_transform(), color="#C86F80", fontsize=7)
ax.set_ylabel("POSITION", color=MUT, fontsize=8, labelpad=8)

# fate band strip
fx = fig.add_axes([0.045, 0.09, 0.66, 0.15], facecolor=BG, sharex=ax)
fx.fill_between(me["round"], pf[:, 0], color="#4F8BE8", alpha=.35, lw=0, step="mid")
fx.plot(me["round"], pf[:, 0], color="#7FB0FF", lw=1.6, drawstyle="steps-mid")
fx.fill_between(me["round"], pf[:, 1], color=RED, alpha=.3, lw=0, step="mid")
fx.set_ylim(0, 1); fx.set_yticks([0, .5, 1]); fx.set_yticklabels(["0%", "50%", "100%"])
fx.tick_params(colors=MUT, labelsize=8, length=0); fx.grid(axis="y", color=GRID, lw=.6)
for s in fx.spines.values(): s.set_visible(False)
fx.set_xlabel("MATCHES PLAYED", color=MUT, fontsize=8, labelpad=6)
fx.text(1, .9, "CHANCE OF A CHAMPIONS LEAGUE PLACE  (10,000 simulated seasons from match odds)",
        color="#7FB0FF", fontsize=8, va="top")
pk = int(np.argmax(pf[:, 0]))
fx.annotate(f"{pf[pk,0]:.0%}", (me['round'].iloc[pk], pf[pk, 0]), xytext=(0, 6), textcoords="offset points",
            color=TXT, fontsize=8.5, ha="center", weight="bold")
fx.annotate(f"{pf[-1,0]:.0%}", (N, pf[-1, 0]), xytext=(8, 0), textcoords="offset points",
            color=TXT, fontsize=8.5, va="center", weight="bold")

# header
fig.text(.045, .945, "PREMIER LEAGUE 2024–25", color=MUT, fontsize=10, weight="bold")
fig.text(.045, .9, "Where every club stood, match by match — against where the market expected them",
         color=TXT, fontsize=17, weight="bold")
for j, (lab, on) in enumerate([("POSITION", True), ("POINTS", False), ("HALF-TIME TABLE", False)]):
    x = .045 + j * .085
    fig.patches.append(FancyBboxPatch((x, .868), .078, .022, boxstyle="round,pad=0,rounding_size=.006",
                       transform=fig.transFigure, fc=COL if on else PANEL, ec=GRID, lw=.8))
    fig.text(x + .039, .879, lab, color="white" if on else MUT, fontsize=7.5, ha="center", va="center", weight="bold")

# team card
cx, cw = .745, .225
fig.patches.append(FancyBboxPatch((cx, .09), cw, .80, boxstyle="round,pad=0,rounding_size=.01",
                   transform=fig.transFigure, fc=PANEL, ec=GRID, lw=1))
fig.patches.append(FancyBboxPatch((cx + .015, .815), .055, .045, boxstyle="round,pad=0,rounding_size=.012",
                   transform=fig.transFigure, fc=COL, ec="none"))
fig.text(cx + .0425, .8375, CODE, color="white", fontsize=13, weight="bold", ha="center", va="center")
fig.text(cx + .08, .846, TEAM.replace("Nott'm", "Nottingham").upper(), color=TXT, fontsize=11.5, weight="bold", va="center")
fig.text(cx + .08, .826, "2024–25 season", color=MUT, fontsize=8.5, va="center")

last = me.iloc[-1]
stats = [("FINAL POSITION", f"{int(last['rank'])}th", TXT), ("POINTS", f"{int(last.c_pts)}", TXT),
         ("EXPECTED POINTS", f"{last.c_xp:.0f}", MUT),
         ("VS EXPECTATION", f"{last.c_pts - last.c_xp:+.0f}", GREEN if last.c_pts > last.c_xp else RED),
         ("GOAL DIFFERENCE", f"{int(last.c_gd):+d}", TXT),
         ("BEST / WORST", f"{me['rank'].min()} / {me['rank'].max()}", TXT),
         ("GOALS PER SHOT ON TARGET", f"{me.gf.sum() / me.sot.sum():.0%}", TXT)]
for j, (lab, val, c) in enumerate(stats):
    y = .765 - j * .062
    fig.text(cx + .015, y, lab, color=MUT, fontsize=8, va="center")
    fig.text(cx + cw - .015, y, val, color=c, fontsize=15 if j == 3 else 13, weight="bold", ha="right", va="center")
    fig.add_artist(plt.Line2D([cx + .015, cx + cw - .015], [y - .028] * 2, color=GRID, lw=.6, transform=fig.transFigure))

fig.text(cx + .015, .3, "FORM", color=MUT, fontsize=8)
res = np.sign(me.gf.to_numpy() - me.ga.to_numpy())
cell = (cw - .03) / 19
for j, r in enumerate(res):
    row, col = divmod(j, 19)
    fig.patches.append(FancyBboxPatch((cx + .015 + col * cell, .265 - row * .03), cell * .82, .022,
                       boxstyle="round,pad=0,rounding_size=.002", transform=fig.transFigure,
                       fc={1: GREEN, 0: AMBER, -1: RED}[r], ec="none", alpha=.9))
fig.text(cx + .015, .19, "W", color=GREEN, fontsize=8, weight="bold")
fig.text(cx + .03, .19, f"{(res==1).sum()}", color=TXT, fontsize=8)
fig.text(cx + .055, .19, "D", color=AMBER, fontsize=8, weight="bold")
fig.text(cx + .07, .19, f"{(res==0).sum()}", color=TXT, fontsize=8)
fig.text(cx + .095, .19, "L", color=RED, fontsize=8, weight="bold")
fig.text(cx + .108, .19, f"{(res==-1).sum()}", color=TXT, fontsize=8)
fig.text(cx + .015, .12, "Solid line: actual position.  Dashed: position\nif every match had gone as the odds expected.",
         color=MUT, fontsize=7.5, linespacing=1.5)

fig.text(.045, .025, "Data: football-data.co.uk (results, shots, closing odds). Mock-up, not final design.",
         color="#566078", fontsize=7.5)
fig.savefig(out, facecolor=BG)
print(out, "peak P(CL)", pf[:, 0].max().round(3), "at match", me['round'].iloc[pk], "final", pf[-1].round(3))
