import { area, curveStepAfter, line, max, scaleLinear, select } from "d3";
import "./style.css";

const BASE = import.meta.env.BASE_URL;
const MAX_COMPARE = 3;
const FALLBACK = ["#F2F2F2", "#FFC145", "#38D6C4", "#C792EA"];
const VIEWS = {
  position: "Position",
  points: "Points",
  ht: "Half-time table",
};

const state = {
  seasons: [],
  season: null,
  data: null,
  view: "position",
  selected: [], // club codes, oldest first
  focus: null, // code shown in the card and fate strip
  compare: false,
  hover: null,
  cursor: null, // { code, i } point under tooltip
  pinned: false,
};
const cache = new Map();

const $ = (id) => document.getElementById(id);
const svg = select("#chart");
const tip = $("tip");

// ---------- helpers ----------

const ordinal = (n) => {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};
const signed = (x) => (x > 0 ? `+${x}` : x < 0 ? `−${Math.abs(x)}` : "0");
const fmtDate = (iso) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const pct = (p) => (p >= 0.995 && p < 1 ? ">99%" : p > 0 && p < 0.005 ? "<1%" : `${Math.round(p * 100)}%`);
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function hexRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function inkFor(h) {
  const lum = hexRgb(h)
    .map((v) => v / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const L = 0.2126 * lum[0] + 0.7152 * lum[1] + 0.0722 * lum[2];
  return L > 0.3 ? "#0E1420" : "#FFFFFF";
}
const near = (a, b) => {
  const [x, y] = [hexRgb(a), hexRgb(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) < 90;
};

const club = (code) => state.data.clubs.find((c) => c.code === code);

/** Colour per selected club; clashing club colours fall back to a distinct palette. */
function selectionColours() {
  const out = new Map();
  const used = [];
  for (const code of state.selected) {
    let col = club(code).color;
    if (used.some((u) => near(u, col))) col = FALLBACK.find((f) => !used.some((u) => near(u, f)));
    used.push(col);
    out.set(code, col);
  }
  return out;
}

// metric per view
function series(c) {
  if (state.view === "points") return { actual: c.pts, expected: c.xpts };
  if (state.view === "ht") return { actual: c.ht_pos, expected: null };
  return { actual: c.pos, expected: c.xpos };
}
const isRank = () => state.view !== "points";

// ---------- URL state ----------

function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  return {
    season: p.get("season"),
    clubs: (p.get("clubs") || "").split(",").filter(Boolean),
    view: p.get("view"),
  };
}
function writeHash() {
  const p = new URLSearchParams();
  p.set("season", state.season);
  if (state.selected.length) p.set("clubs", state.selected.join(","));
  if (state.view !== "position") p.set("view", state.view);
  history.replaceState(null, "", `#${p.toString()}`);
}

// ---------- data ----------

async function loadSeason(label) {
  if (!cache.has(label)) {
    const res = await fetch(`${BASE}data/${label}.json`);
    if (!res.ok) throw new Error(`Could not load ${label}`);
    cache.set(label, await res.json());
  }
  state.season = label;
  state.data = cache.get(label);
  const codes = new Set(state.data.clubs.map((c) => c.code));
  state.selected = state.selected.filter((c) => codes.has(c));
  if (!codes.has(state.focus)) state.focus = state.selected.at(-1) ?? null;
  state.cursor = null;
  state.pinned = false;
}

// ---------- selection ----------

function toggleClub(code, additive) {
  const compare = additive || state.compare;
  const has = state.selected.includes(code);
  if (compare) {
    if (has) {
      state.selected = state.selected.filter((c) => c !== code);
    } else {
      if (state.selected.length >= MAX_COMPARE) state.selected.shift();
      state.selected.push(code);
    }
  } else {
    state.selected = has && state.selected.length === 1 ? [] : [code];
  }
  state.focus = state.selected.includes(code) ? code : (state.selected.at(-1) ?? null);
  state.cursor = null;
  state.pinned = false;
  hideTip();
  render();
}

function clearSelection() {
  state.selected = [];
  state.focus = null;
  state.cursor = null;
  hideTip();
  render();
}

// ---------- rendering ----------

function renderControls() {
  const sel = $("season");
  if (!sel.options.length) {
    for (const s of state.seasons) sel.add(new Option(s, s));
  }
  sel.value = state.season;

  const accent = state.focus ? selectionColours().get(state.focus) : null;
  document.querySelectorAll(".seg button").forEach((b) => {
    const on = b.dataset.view === state.view;
    b.setAttribute("aria-pressed", String(on));
    b.style.setProperty("--accent", accent || "#3c4a6b");
    b.style.setProperty("--accent-ink", accent ? inkFor(accent) : "#fff");
  });
  $("compare").setAttribute("aria-pressed", String(state.compare));
  $("clear").hidden = state.selected.length === 0;

  const cols = selectionColours();
  const list = select("#clubs")
    .selectAll("button")
    .data(state.data.clubs, (d) => d.code)
    .join("button")
    .attr("type", "button")
    .attr("class", "club-pill")
    .attr("data-code", (d) => d.code)
    .attr("aria-label", (d) => `${d.name}, finished ${ordinal(d.pos.at(-1))}`)
    .attr("title", (d) => d.name)
    .attr("aria-pressed", (d) => String(state.selected.includes(d.code)))
    .text((d) => d.code)
    .each(function (d) {
      const c = cols.get(d.code) || d.color;
      this.style.setProperty("--c", c);
      this.style.setProperty("--ink", inkFor(c));
    });
  list.order();
}

function layout() {
  const wrap = $("chart-wrap");
  const width = Math.max(wrap.clientWidth || 720, 320);
  const narrow = window.matchMedia("(max-width: 760px)").matches;
  const chartH = narrow ? 380 : 450;
  const fateH = narrow ? 110 : 120;
  const m = { top: 14, right: 70, bottom: 30, left: 44 };
  const gap = 58;
  const H = m.top + chartH + gap + fateH + m.bottom;
  return { width, H, m, chartH, fateH, gap, iw: width - m.left - m.right };
}

function render() {
  if (!state.data) return;
  renderControls();
  renderChart();
  renderCard();
  writeHash();
}

function renderChart() {
  const d = state.data;
  const L = layout();
  const n = d.rounds;
  const rank = isRank();
  const cols = selectionColours();
  const sel = new Set(state.selected);

  svg.attr("viewBox", `0 0 ${L.width} ${L.H}`).attr("height", L.H);
  svg.selectAll("*").remove();
  svg.attr(
    "aria-label",
    `${VIEWS[state.view]} chart for the Premier League ${d.season}. ` +
      (state.focus
        ? `${club(state.focus).name} highlighted. Use left and right arrow keys to step through its matches.`
        : "No club selected; choose a club from the list above."),
  );

  const x = scaleLinear()
    .domain([1, n])
    .range([L.m.left, L.m.left + L.iw]);
  let y;
  if (rank) {
    y = scaleLinear()
      .domain([0.5, 20.5])
      .range([L.m.top, L.m.top + L.chartH]);
  } else {
    const top = max(d.clubs, (c) => Math.max(max(c.pts), max(c.xpts)));
    const bottom = Math.min(0, ...d.clubs.map((c) => Math.min(...c.pts)));
    y = scaleLinear()
      .domain([bottom, Math.ceil((top + 2) / 10) * 10])
      .range([L.m.top + L.chartH, L.m.top]);
  }

  const g = svg.append("g");

  // zone bands (position views only)
  if (rank) {
    g.append("rect")
      .attr("x", L.m.left - 6)
      .attr("width", L.iw + 12)
      .attr("y", y(0.5))
      .attr("height", y(d.cl_places + 0.5) - y(0.5))
      .attr("fill", "var(--cl-band)");
    g.append("rect")
      .attr("x", L.m.left - 6)
      .attr("width", L.iw + 12)
      .attr("y", y(20.5 - d.relegated))
      .attr("height", y(20.5) - y(20.5 - d.relegated))
      .attr("fill", "var(--rel-band)");
    g.append("text")
      .attr("class", "zone-label")
      .attr("x", L.m.left + 4)
      .attr("y", y(0.5) + 12)
      .attr("fill", "#7F9FCF")
      .text(`CHAMPIONS LEAGUE (TOP ${d.cl_places})`);
    g.append("text")
      .attr("class", "zone-label")
      .attr("x", L.m.left + 4)
      .attr("y", y(20.5) - 5)
      .attr("fill", "#D08595")
      .text("RELEGATION");
  }

  // grid + axes
  const yTicks = rank ? Array.from({ length: 20 }, (_, i) => i + 1) : y.ticks(8);
  const ax = g.append("g").attr("class", "axis");
  ax.selectAll("line.gridline")
    .data(yTicks)
    .join("line")
    .attr("class", "gridline")
    .attr("x1", L.m.left)
    .attr("x2", L.m.left + L.iw)
    .attr("y1", (t) => y(t))
    .attr("y2", (t) => y(t));
  ax.selectAll("text.yt")
    .data(yTicks)
    .join("text")
    .attr("class", "yt")
    .attr("x", L.m.left - 10)
    .attr("y", (t) => y(t))
    .attr("dy", "0.35em")
    .attr("text-anchor", "end")
    .text((t) => t);
  const xTicks = [1, 5, 10, 15, 20, 25, 30, 35, n].filter((v, i, a) => v <= n && a.indexOf(v) === i);
  ax.selectAll("text.xt")
    .data(xTicks)
    .join("text")
    .attr("class", "xt")
    .attr("x", (t) => x(t))
    .attr("y", L.m.top + L.chartH + 18)
    .attr("text-anchor", "middle")
    .text((t) => t);
  g.append("text")
    .attr("class", "axis-title")
    .attr("transform", `translate(12,${L.m.top + L.chartH / 2}) rotate(-90)`)
    .attr("text-anchor", "middle")
    .text(state.view === "points" ? "POINTS" : state.view === "ht" ? "HALF-TIME TABLE POSITION" : "POSITION");

  const lineGen = line()
    .x((_, i) => x(i + 1))
    .y((v) => y(v));

  // grey lines for all clubs not selected
  const others = d.clubs.filter((c) => !sel.has(c.code));
  const greys = g.append("g").attr("class", "greys");
  greys
    .selectAll("path.club-line")
    .data(others, (c) => c.code)
    .join("path")
    .attr("class", "club-line")
    .attr("data-code", (c) => c.code)
    .attr("d", (c) => lineGen(series(c).actual));
  greys
    .selectAll("text.end-label")
    .data(others, (c) => c.code)
    .join("text")
    .attr("class", "end-label")
    .attr("data-code", (c) => c.code)
    .attr("x", x(n) + 8)
    .attr("y", (c) => y(series(c).actual.at(-1)))
    .attr("dy", "0.35em")
    .text((c) => c.code)
    .on("click", (ev, c) => toggleClub(c.code, ev.shiftKey || ev.metaKey || ev.ctrlKey))
    .on("pointerenter", (_, c) => setHover(c.code))
    .on("pointerleave", () => setHover(null));
  greys
    .selectAll("path.hit")
    .data(others, (c) => c.code)
    .join("path")
    .attr("class", "hit")
    .attr("d", (c) => lineGen(series(c).actual))
    .on("click", (ev, c) => toggleClub(c.code, ev.shiftKey || ev.metaKey || ev.ctrlKey))
    .on("pointerenter", (ev, c) => ev.pointerType !== "touch" && setHover(c.code))
    .on("pointerleave", () => setHover(null));

  // selected clubs, drawn last so they sit on top; the focused club on the very top
  const order = state.selected.filter((c) => c !== state.focus).concat(state.focus ? [state.focus] : []);
  const single = state.selected.length === 1;
  const labelYs = [];
  for (const code of order) {
    const c = club(code);
    const col = cols.get(code);
    const s = series(c);
    const sg = g.append("g").attr("class", "sel").attr("data-code", code);
    if (s.expected) {
      sg.append("path")
        .attr("d", lineGen(s.expected))
        .attr("fill", "none")
        .attr("stroke", col)
        .attr("stroke-width", 1.6)
        .attr("stroke-dasharray", "5 4")
        .attr("opacity", 0.85);
    }
    for (const [w, a] of [
      [10, 0.08],
      [6, 0.16],
    ]) {
      sg.append("path")
        .attr("d", lineGen(s.actual))
        .attr("fill", "none")
        .attr("stroke", col)
        .attr("stroke-width", w)
        .attr("stroke-linecap", "round")
        .attr("stroke-linejoin", "round")
        .attr("opacity", a);
    }
    sg.append("path")
      .attr("class", "sel-line")
      .attr("d", lineGen(s.actual))
      .attr("fill", "none")
      .attr("stroke", col)
      .attr("stroke-width", 2.8)
      .attr("stroke-linecap", "round")
      .attr("stroke-linejoin", "round");
    sg.append("path")
      .attr("class", "hit")
      .attr("d", lineGen(s.actual))
      .on("click", (ev) => toggleClub(code, ev.shiftKey || ev.metaKey || ev.ctrlKey));
    sg.selectAll("circle.dot")
      .data(s.actual)
      .join("circle")
      .attr("class", "dot")
      .attr("cx", (_, i) => x(i + 1))
      .attr("cy", (v) => y(v))
      .attr("r", 2.6)
      .attr("fill", "#fff");

    // turning points (curated only)
    const tps = d.turning_points.filter((t) => t.club === code);
    sg.selectAll("circle.tp")
      .data(tps)
      .join("circle")
      .attr("class", "tp")
      .attr("cx", (t) => x(t.round))
      .attr("cy", (t) => y(s.actual[t.round - 1]))
      .attr("r", 8)
      .attr("fill", "none")
      .attr("stroke", "#fff")
      .attr("stroke-width", 1.5);

    sg.selectAll("circle.dot-hit")
      .data(s.actual)
      .join("circle")
      .attr("class", "dot-hit")
      .attr("cx", (_, i) => x(i + 1))
      .attr("cy", (v) => y(v))
      .attr("r", 9)
      .on("pointerenter", (ev, _v) => {
        if (ev.pointerType === "touch") return;
        const i = sg.selectAll("circle.dot-hit").nodes().indexOf(ev.currentTarget);
        showTip(code, i, false);
      })
      .on("pointerleave", (ev) => {
        if (ev.pointerType !== "touch" && !state.pinned) hideTip();
      })
      .on("click", (ev) => {
        ev.stopPropagation();
        const i = sg.selectAll("circle.dot-hit").nodes().indexOf(ev.currentTarget);
        if (state.focus !== code) {
          state.focus = code;
          render();
        }
        showTip(code, i, true);
      });

    // end labels, nudged apart
    const endY = y(s.actual.at(-1));
    let ly = endY;
    while (labelYs.some((u) => Math.abs(u - ly) < 12)) ly += 12;
    labelYs.push(ly);
    sg.append("text")
      .attr("x", x(n) + 8)
      .attr("y", ly)
      .attr("dy", "0.35em")
      .attr("fill", col)
      .attr("font-size", 11)
      .attr("font-weight", 800)
      .text(single ? "actual" : code);
    if (single && s.expected) {
      let ey = y(s.expected.at(-1));
      if (Math.abs(ey - ly) < 12) ey = ly + (ey >= ly ? 12 : -12);
      labelYs.push(ey);
      sg.append("text")
        .attr("x", x(n) + 8)
        .attr("y", ey)
        .attr("dy", "0.35em")
        .attr("fill", col)
        .attr("opacity", 0.85)
        .attr("font-size", 11)
        .text("expected");
    }
  }

  // grey end labels: drop any that would overlap a selected label or a grey label above it
  const taken = labelYs.slice();
  const greyLabels = greys.selectAll("text.end-label").nodes();
  greyLabels.sort((a, b) => +a.getAttribute("y") - +b.getAttribute("y"));
  for (const el of greyLabels) {
    const ly = +el.getAttribute("y");
    const clash = taken.some((u) => Math.abs(u - ly) < 11);
    el.setAttribute("visibility", clash ? "hidden" : "visible");
    if (!clash) taken.push(ly);
  }

  // cursor ring (keyboard / tap)
  g.append("circle").attr("class", "cursor-ring").attr("r", 6).attr("visibility", "hidden");

  renderFate(g, x, L);

  $("prompt").hidden = state.selected.length > 0;
  updateHover();
  if (state.cursor) showTip(state.cursor.code, state.cursor.i, state.pinned);
}

function renderFate(g, x, L) {
  const d = state.data;
  const top = L.m.top + L.chartH + L.gap;
  const fy = scaleLinear()
    .domain([0, 1])
    .range([top + L.fateH, top]);
  const fg = g.append("g").attr("class", "fate");

  for (const t of [0, 0.5, 1]) {
    fg.append("line")
      .attr("class", "gridline")
      .attr("x1", L.m.left)
      .attr("x2", L.m.left + L.iw)
      .attr("y1", fy(t))
      .attr("y2", fy(t));
    fg.append("text")
      .attr("class", "axis")
      .attr("x", L.m.left - 10)
      .attr("y", fy(t))
      .attr("dy", "0.35em")
      .attr("text-anchor", "end")
      .attr("fill", "var(--mut)")
      .attr("font-size", 11)
      .text(`${t * 100}%`);
  }
  fg.append("text")
    .attr("class", "axis-title")
    .attr("x", L.m.left + L.iw / 2)
    .attr("y", top + L.fateH + 24)
    .attr("text-anchor", "middle")
    .text("MATCHES PLAYED");

  if (!state.focus) {
    fg.append("text")
      .attr("class", "fate-empty")
      .attr("x", L.m.left + L.iw / 2)
      .attr("y", top + L.fateH / 2)
      .attr("text-anchor", "middle")
      .text("Pick a club to see how its chances of Europe and relegation moved");
    return;
  }
  const c = club(state.focus);
  const n = d.rounds;
  // step through each match: value i holds from match i to match i+1
  const xs = (i) => x(Math.min(i + 1, n));
  const ext = (arr) => arr.concat([arr.at(-1)]);
  const mk = (arr) =>
    area()
      .curve(curveStepAfter)
      .x((_, i) => xs(i))
      .y0(fy(0))
      .y1((v) => fy(v))(ext(arr));
  const mkLine = (arr) =>
    line()
      .curve(curveStepAfter)
      .x((_, i) => xs(i))
      .y((v) => fy(v))(ext(arr));

  fg.append("path").attr("d", mk(c.p_top)).attr("fill", "#4F8BE8").attr("opacity", 0.35);
  fg.append("path").attr("d", mkLine(c.p_top)).attr("fill", "none").attr("stroke", "#7FB0FF").attr("stroke-width", 1.6);
  fg.append("path").attr("d", mk(c.p_rel)).attr("fill", "#FF5A6E").attr("opacity", 0.3);
  fg.append("path").attr("d", mkLine(c.p_rel)).attr("fill", "none").attr("stroke", "#FF8595").attr("stroke-width", 1.4);

  fg.append("text")
    .attr("class", "fate-title")
    .attr("x", L.m.left)
    .attr("y", top - 22)
    .attr("fill", "#9CC2FF")
    .text(`${c.code}: CHANCE OF A CHAMPIONS LEAGUE PLACE`);
  fg.append("text")
    .attr("class", "fate-title")
    .attr("x", L.m.left)
    .attr("y", top - 8)
    .attr("fill", "#FF8F9E")
    .text("AND OF RELEGATION, AS IT LOOKED AFTER EACH MATCH");

  const last = n - 1;
  const endLabels = [
    [c.p_top[last], "#9CC2FF"],
    [c.p_rel[last], "#FF8F9E"],
  ];
  const yEnd = endLabels.map(([v]) => fy(v));
  if (Math.abs(yEnd[0] - yEnd[1]) < 12) yEnd[1] = yEnd[0] + (yEnd[1] >= yEnd[0] ? 12 : -12);
  endLabels.forEach(([v, col], k) => {
    fg.append("text")
      .attr("x", x(n) + 8)
      .attr("y", yEnd[k])
      .attr("dy", "0.35em")
      .attr("fill", col)
      .attr("font-size", 11)
      .attr("font-weight", 700)
      .text(pct(v));
  });

  // hit strip for fate values
  fg.selectAll("rect.fate-hit")
    .data(c.p_top)
    .join("rect")
    .attr("class", "fate-hit")
    .attr("x", (_, i) => xs(i) - (x(2) - x(1)) / 2)
    .attr("width", x(2) - x(1))
    .attr("y", top)
    .attr("height", L.fateH)
    .attr("fill", "transparent")
    .on("pointerenter", (ev, _v) => {
      if (ev.pointerType === "touch") return;
      showTip(c.code, fg.selectAll("rect.fate-hit").nodes().indexOf(ev.currentTarget), false);
    })
    .on("pointerleave", (ev) => ev.pointerType !== "touch" && !state.pinned && hideTip())
    .on("click", (ev) => {
      ev.stopPropagation();
      showTip(c.code, fg.selectAll("rect.fate-hit").nodes().indexOf(ev.currentTarget), true);
    });
}

function setHover(code) {
  state.hover = code;
  updateHover();
}

function updateHover() {
  const code = state.hover;
  svg.selectAll(".greys .club-line, .greys .end-label").classed("hot", function () {
    return this.dataset.code === code;
  });
  document.querySelectorAll(".club-pill").forEach((b) => b.classList.toggle("hot", b.dataset.code === code));
  if (code) svg.select(`.greys .club-line[data-code="${code}"]`).raise();
}

// ---------- tooltip ----------

function tipHtml(code, i) {
  const c = club(code);
  const ht = state.view === "ht";
  const gf = ht ? c.ht_gf[i] : c.gf[i];
  const ga = ht ? c.ht_ga[i] : c.ga[i];
  const res = gf > ga ? "W" : gf === ga ? "D" : "L";
  const resCls = { W: "pos-good", D: "", L: "pos-bad" }[res];
  const opp = club(c.opp[i]);
  const venue = c.venue[i] === "H" ? "home" : "away";
  const pts = ht ? c.ht_pts[i] : c.pts[i];
  const pos = ht ? c.ht_pos[i] : c.pos[i];
  const won = gf > ga ? 3 : gf === ga ? 1 : 0;
  const xp = 3 * c.pwin[i] + c.pdraw[i];
  const tp = state.data.turning_points.find((t) => t.club === code && t.round === i + 1);
  const col = selectionColours().get(code) || c.color;
  return `
    <div class="t-head"><span class="mini-pill" style="--c:${col};--ink:${inkFor(col)}">${c.code}</span>
      Match ${i + 1}</div>
    <div class="t-sub">${fmtDate(c.date[i])} · ${venue} vs ${esc(opp ? opp.name : c.opp[i])}</div>
    <div><span class="t-res ${resCls}">${res} ${gf}–${ga}</span>${ht ? " at half-time" : ""}
      · ${won} pt${won === 1 ? "" : "s"}</div>
    <div>After it: <b>${ordinal(pos)}</b>, ${pts} pts${ht ? " (half-time table)" : ""}</div>
    ${ht ? "" : `<div class="t-sub">Market expected ${xp.toFixed(1)} pts from this match</div>`}
    <div class="t-sub">Chance of top ${state.data.cl_places}: ${pct(c.p_top[i])} · relegation: ${pct(c.p_rel[i])}</div>
    ${tp ? `<div style="margin-top:4px">${esc(tp.note)}</div>` : ""}`;
}

function showTip(code, i, pinned) {
  if (i < 0 || !state.data) return;
  state.cursor = { code, i };
  state.pinned = pinned;
  tip.innerHTML = tipHtml(code, i);
  tip.hidden = false;
  // position next to the point
  const L = layout();
  const n = state.data.rounds;
  const c = club(code);
  const xPos = L.m.left + (L.iw * i) / (n - 1);
  const sg = svg.select(`.sel[data-code="${code}"]`);
  const dot = sg.selectAll("circle.dot").nodes()[i];
  const yPos = dot ? +dot.getAttribute("cy") : L.m.top + 20;
  const ring = svg.select(".cursor-ring");
  if (dot) ring.attr("cx", xPos).attr("cy", yPos).attr("stroke", c.color).attr("visibility", "visible");
  const wrap = $("chart-wrap");
  const scale = wrap.clientWidth / L.width || 1;
  const tw = tip.offsetWidth;
  const th = tip.offsetHeight;
  // keep the tooltip inside the visible part of the (possibly side-scrolled) chart
  const sc = $("chart-scroll");
  const visL = sc.scrollLeft + 4;
  const visR = sc.scrollLeft + Math.min(sc.clientWidth, wrap.clientWidth) - 4;
  let left = xPos * scale + 14;
  if (left + tw > visR) left = xPos * scale - tw - 14;
  if (left < visL) left = Math.max(visL, visR - tw);
  let top = yPos * scale - th / 2;
  if (left <= xPos * scale && left + tw >= xPos * scale) {
    // no room beside the point (phone): put the tooltip above or below it
    top = yPos * scale - th - 14 >= 4 ? yPos * scale - th - 14 : yPos * scale + 14;
  }
  top = Math.max(4, Math.min(top, wrap.clientHeight - th - 4));
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}

function hideTip() {
  tip.hidden = true;
  state.pinned = false;
  svg.select(".cursor-ring").attr("visibility", "hidden");
}

// ---------- card ----------

function renderCard() {
  const card = $("card");
  const d = state.data;
  if (!state.focus) {
    card.innerHTML = `
      <h2>${d.season} season</h2>
      <p>Each line is one club: its league position after each of its ${d.rounds} matches.</p>
      <ul>
        <li>Click or tap a line, or a club code above, to follow one club.</li>
        <li>Turn on <b>Compare</b> (or hold Shift) to add up to ${MAX_COMPARE} clubs.</li>
        <li>Hover or tap a match point for the score.</li>
      </ul>
      <p>The dashed line shows where the club would have stood if every match had gone as the market expected.</p>`;
    return;
  }
  const c = club(state.focus);
  const cols = selectionColours();
  const col = cols.get(c.code);
  const n = d.rounds - 1;
  const res = c.gf.map((g, i) => (g > c.ga[i] ? "W" : g === c.ga[i] ? "D" : "L"));
  const count = (r) => res.filter((x) => x === r).length;
  const pitchPts = 3 * count("W") + count("D");
  const adj = d.adjustments.filter((a) => a.club === c.code);
  const adjTotal = adj.reduce((s, a) => s + a.points, 0);
  const vs = Math.round(pitchPts - c.xpts[n]);
  const goals = c.gf.reduce((a, b) => a + b, 0);
  const sot = c.sot.reduce((a, b) => a + b, 0);
  const best = Math.min(...c.pos);
  const worst = Math.max(...c.pos);
  const pill = (code) => {
    const k = club(code);
    const kc = cols.get(code);
    return `<button type="button" class="club-pill" data-focus="${code}" aria-pressed="${code === c.code}"
      style="--c:${kc};--ink:${inkFor(kc)}" title="${esc(k.name)}">${code}</button>`;
  };
  const tps = d.turning_points.filter((t) => t.club === c.code);
  card.innerHTML = `
    ${state.selected.length > 1 ? `<div class="focus-tabs" role="group" aria-label="Show club">${state.selected.map(pill).join("")}</div>` : ""}
    <div class="card-head">
      <span class="code-pill" style="--c:${col};--ink:${inkFor(col)}">${c.code}</span>
      <div><div class="club-name">${esc(c.name)}</div><div class="club-season">${d.season} season</div></div>
    </div>
    <dl class="stats">
      <div class="stat"><dt>Final position</dt><dd>${ordinal(c.pos[n])}</dd></div>
      <div class="stat"><dt>Points</dt><dd>${c.pts[n]}</dd></div>
      <div class="stat"><dt>Expected points</dt><dd style="color:var(--mut)">${Math.round(c.xpts[n])}</dd></div>
      <div class="stat"><dt>vs expectation</dt><dd class="big ${vs > 0 ? "pos-good" : vs < 0 ? "pos-bad" : ""}">${signed(vs)}</dd></div>
      <div class="stat"><dt>Goal difference</dt><dd>${signed(c.gd[n])}</dd></div>
      <div class="stat"><dt>Best / worst</dt><dd>${best} / ${worst}</dd></div>
      <div class="stat"><dt>Goals per shot on target</dt><dd>${sot ? Math.round((100 * goals) / sot) : 0}%</dd></div>
    </dl>
    <div class="form-title">FORM</div>
    <div class="form" role="img" aria-label="Results in order: ${res.join(" ")}">
      ${res.map((r, i) => `<span class="${r}" title="Match ${i + 1}: ${r} ${c.gf[i]}–${c.ga[i]} vs ${c.opp[i]}"></span>`).join("")}
    </div>
    <div class="wdl"><span><b class="W">W</b> ${count("W")}</span><span><b class="D">D</b> ${count("D")}</span><span><b class="L">L</b> ${count("L")}</span></div>
    ${
      adjTotal
        ? `<p class="note">Points include a deduction of ${Math.abs(adjTotal)}: ${adj
            .map((a) => `${signed(a.points)} on ${fmtDate(a.date)} (${esc(a.note.toLowerCase())})`)
            .join("; ")}. "vs expectation" compares points won on the pitch.</p>`
        : ""
    }
    ${
      tps.length
        ? `<div class="form-title">TURNING POINTS</div><ul class="tp-list">${tps
            .map((t) => `<li>Match ${t.round}: ${esc(t.note)} <a href="${esc(t.source)}" rel="noopener">source</a></li>`)
            .join("")}</ul>`
        : ""
    }
    <p class="note">Solid line: actual. Dashed: if every match had gone as the market expected.</p>`;
  card.querySelectorAll("[data-focus]").forEach((b) =>
    b.addEventListener("click", () => {
      state.focus = b.dataset.focus;
      state.cursor = null;
      hideTip();
      render();
    }),
  );
}

// ---------- events ----------

function bind() {
  $("season").addEventListener("change", async (e) => {
    await loadSeason(e.target.value);
    hideTip();
    render();
  });
  document.querySelectorAll(".seg button").forEach((b) =>
    b.addEventListener("click", () => {
      state.view = b.dataset.view;
      render();
    }),
  );
  $("compare").addEventListener("click", () => {
    state.compare = !state.compare;
    renderControls();
  });
  $("clear").addEventListener("click", clearSelection);
  $("clubs").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-code]");
    if (b) toggleClub(b.dataset.code, e.shiftKey || e.metaKey || e.ctrlKey);
  });
  $("clubs").addEventListener("pointerover", (e) => {
    const b = e.target.closest("button[data-code]");
    if (b && e.pointerType !== "touch") setHover(b.dataset.code);
  });
  $("clubs").addEventListener("pointerout", () => setHover(null));
  $("clubs").addEventListener("focusin", (e) => setHover(e.target.dataset.code || null));
  $("clubs").addEventListener("focusout", () => setHover(null));

  // keyboard: step through the focused club's matches
  $("chart").addEventListener("keydown", (e) => {
    if (!state.focus) return;
    const n = state.data.rounds;
    const cur = state.cursor && state.cursor.code === state.focus ? state.cursor.i : -1;
    let i = null;
    if (e.key === "ArrowRight") i = Math.min(n - 1, cur + 1);
    else if (e.key === "ArrowLeft") i = cur < 0 ? n - 1 : Math.max(0, cur - 1);
    else if (e.key === "Home") i = 0;
    else if (e.key === "End") i = n - 1;
    else if (e.key === "Escape") {
      state.cursor = null;
      hideTip();
      return;
    }
    if (i !== null) {
      e.preventDefault();
      showTip(state.focus, i, true);
    }
  });
  $("chart").addEventListener("blur", () => {
    if (state.pinned) hideTip();
  });
  // tap elsewhere closes a pinned tooltip
  document.addEventListener("click", (e) => {
    if (state.pinned && !e.target.closest(".dot-hit, .fate-hit")) {
      state.cursor = null;
      hideTip();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.selected.length && document.activeElement !== $("chart")) clearSelection();
  });

  // links to another season / club (e.g. a shared URL) while the page is open
  window.addEventListener("hashchange", async () => {
    const h = readHash();
    if (h.view && VIEWS[h.view]) state.view = h.view;
    state.selected = h.clubs.slice(0, MAX_COMPARE);
    state.focus = state.selected.at(-1) ?? null;
    if (h.season && state.seasons.includes(h.season)) await loadSeason(h.season);
    else await loadSeason(state.season);
    hideTip();
    render();
  });

  let raf = 0;
  let lastWidth = $("chart-wrap").clientWidth;
  new ResizeObserver(() => {
    const w = $("chart-wrap").clientWidth;
    if (w === lastWidth) return;
    lastWidth = w;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => state.data && renderChart());
  }).observe($("chart-scroll"));
}

async function init() {
  try {
    const idx = await (await fetch(`${BASE}data/index.json`)).json();
    state.seasons = idx.seasons;
    const h = readHash();
    if (h.view && VIEWS[h.view]) state.view = h.view;
    state.selected = h.clubs.slice(0, MAX_COMPARE);
    state.focus = state.selected.at(-1) ?? null;
    await loadSeason(state.seasons.includes(h.season) ? h.season : state.seasons[0]);
    bind();
    render();
    document.body.dataset.ready = "true";
  } catch (err) {
    $("card").innerHTML = `<p class="error">Could not load the data: ${esc(err.message)}</p>`;
    throw err;
  }
}

init();
