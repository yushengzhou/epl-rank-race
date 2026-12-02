import { area, curveStepAfter, line, max, scaleLinear, select } from "d3";
import "./style.css";

const BASE = import.meta.env.BASE_URL;
const MAX_COMPARE = 3;
const EARLY = 4; // first matches shaded as "early, rough" in the chances strip
const FALLBACK = ["#F2F2F2", "#FFC145", "#38D6C4", "#C792EA"];
const BG = "#0E1420";
const VIEWS = {
  position: "Position",
  points: "Points",
  ht: "If games ended at half-time",
};

const state = {
  seasons: [],
  season: null,
  data: null,
  view: "position",
  selected: [], // club codes, oldest first
  focus: null, // code shown in the card and chances strip
  compare: false,
  hover: null,
  cursor: null, // { code, i } match under the tooltip
  pinned: false,
};
const cache = new Map();

const $ = (id) => document.getElementById(id);
const svg = select("#chart");
const fsvg = select("#fate");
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
/** Percentage; exact 0% / 100% only when settled by arithmetic (state "0" / "1"), else <1% / >99%. */
/** Percentage; exact 0% / 100% only when settled by arithmetic (state "0" / "1"), else <1% / >99%. */
const pct = (p, st = "-") => {
  if (st === "0") return "0%";
  if (st === "1") return "100%";
  if (p < 0.005) return "<1%";
  if (p > 0.995) return ">99%";
  return `${Math.round(p * 100)}%`;
};
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function hexRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function luminance(h) {
  const [r, g, b] = hexRgb(h)
    .map((v) => v / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
/** Text colour with the better contrast on background ``h`` (same rule as the pipeline). */
const inkFor = (h) => (contrast(h, BG) >= contrast(h, "#FFFFFF") ? BG : "#FFFFFF");
const near = (a, b) => {
  const [x, y] = [hexRgb(a), hexRgb(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) < 90;
};

const club = (code) => state.data.clubs.find((c) => c.code === code);

/** Colour and text ink per selected club; clashing colours fall back to a distinct palette. */
function selectionColours() {
  const out = new Map();
  const used = [];
  for (const code of state.selected) {
    const c = club(code);
    let col = c.color;
    let ink = c.ink;
    if (used.some((u) => near(u, col))) {
      col = FALLBACK.find((f) => !used.some((u) => near(u, f)));
      ink = inkFor(col);
    }
    used.push(col);
    out.set(code, { col, ink });
  }
  return out;
}
const colourOf = (code) => selectionColours().get(code) || { col: club(code).color, ink: club(code).ink };

function series(c) {
  if (state.view === "points") return { actual: c.pts, expected: c.xpts };
  if (state.view === "ht") return { actual: c.ht_pos, expected: null };
  return { actual: c.pos, expected: c.xpos };
}
const isRank = () => state.view !== "points";

/** Rounds where a club's points adjustment changes, with the adjustments behind each change. */
function adjustmentMarks(c) {
  const out = [];
  for (let i = 0; i < c.adj.length; i++) {
    const prev = i ? c.adj[i - 1] : 0;
    if (c.adj[i] === prev) continue;
    const from = i ? c.date[i - 1] : "0000-00-00";
    const items = state.data.adjustments.filter((a) => a.club === c.code && a.date > from && a.date <= c.date[i]);
    out.push({ i, change: c.adj[i] - prev, items });
  }
  return out;
}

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

function announce() {
  const live = $("live");
  if (!state.focus) {
    live.textContent = "No club selected.";
    return;
  }
  const c = club(state.focus);
  live.textContent = `${c.name} selected: finished ${ordinal(c.pos.at(-1))} with ${c.pts.at(-1)} points.`;
}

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
  hideTip();
  render();
  announce();
}

function clearSelection() {
  state.selected = [];
  state.focus = null;
  state.cursor = null;
  hideTip();
  render();
  announce();
}

// ---------- layout ----------

function layout() {
  const wrap = $("chart-wrap");
  const width = Math.max(wrap.clientWidth || 720, 320);
  const narrow = window.matchMedia("(max-width: 760px)").matches;
  const chartH = narrow ? 380 : 450;
  const m = { top: 14, right: 104, bottom: 30, left: 44 };
  const lane = 52;
  const laneGap = 34;
  return {
    width,
    m,
    chartH,
    H: m.top + chartH + m.bottom,
    lane,
    laneGap,
    fateH: 22 + lane + laneGap + lane + 40,
    iw: width - m.left - m.right,
  };
}

/** Spread label positions so none are closer than ``gap``, keeping them inside [lo, hi]. */
function spread(items, gap, lo, hi) {
  items.sort((a, b) => a.y0 - b.y0 || (a.order ?? 0) - (b.order ?? 0));
  items.forEach((it, k) => {
    it.y = k ? Math.max(it.y0, items[k - 1].y + gap) : Math.max(it.y0, lo);
  });
  if (items.length && items.at(-1).y > hi) {
    items.at(-1).y = hi;
    for (let k = items.length - 2; k >= 0; k--) items[k].y = Math.min(items[k].y, items[k + 1].y - gap);
  }
  return items;
}

// ---------- rendering ----------

function render() {
  if (!state.data) return;
  renderControls();
  renderChart();
  renderFate();
  renderCard();
  writeHash();
}

function renderControls() {
  const sel = $("season");
  if (!sel.options.length) {
    for (const s of state.seasons) sel.add(new Option(s, s));
  }
  sel.value = state.season;

  document.querySelectorAll(".seg button").forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.view === state.view));
  });
  $("compare").setAttribute("aria-pressed", String(state.compare));
  $("clear").hidden = state.selected.length === 0;

  const cols = selectionColours();
  select("#clubs")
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
      const c = cols.get(d.code) || { col: d.color, ink: d.ink };
      this.style.setProperty("--c", c.col);
      this.style.setProperty("--ink", c.ink);
    })
    .order();

  $("prompt").innerHTML = state.selected.length
    ? "Hover or tap a point for that match. <b>Compare</b> (or Shift-click) adds up to 3 clubs."
    : "<b>Click a club</b> (its line or its code above) to follow its season.";
}

function renderChart() {
  const d = state.data;
  const L = layout();
  const n = d.rounds;
  const rank = isRank();
  const showBands = state.view === "position";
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
    const bottom = Math.min(0, ...d.clubs.map((c) => Math.min(...c.pts, ...c.xpts)));
    y = scaleLinear()
      .domain([Math.floor(bottom / 10) * 10, Math.ceil((top + 2) / 10) * 10])
      .range([L.m.top + L.chartH, L.m.top]);
  }
  const g = svg.append("g");

  if (showBands) {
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
  const xTicks = xTickValues(n);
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
    .text(
      state.view === "points" ? "POINTS" : state.view === "ht" ? "POSITION IF GAMES ENDED AT HALF-TIME" : "POSITION",
    );

  const lineGen = line()
    .x((_, i) => x(i + 1))
    .y((v) => y(v));

  // grey lines for every club not selected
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
    .selectAll("path.hit")
    .data(others, (c) => c.code)
    .join("path")
    .attr("class", "hit")
    .attr("d", (c) => lineGen(series(c).actual))
    .on("click", (ev, c) => toggleClub(c.code, ev.shiftKey || ev.metaKey || ev.ctrlKey))
    .on("pointerenter", (ev, c) => ev.pointerType !== "touch" && setHover(c.code))
    .on("pointerleave", () => setHover(null));

  // selected clubs on top; the focused club last
  const order = state.selected.filter((c) => c !== state.focus).concat(state.focus ? [state.focus] : []);
  const labels = others.map((c) => ({ y0: y(series(c).actual.at(-1)), text: c.code, code: c.code, grey: true }));
  for (const code of order) {
    const c = club(code);
    const { col } = cols.get(code);
    const s = series(c);
    const sg = g.append("g").attr("class", "sel").attr("data-code", code);
    if (s.expected) {
      sg.append("path")
        .attr("class", "exp-line")
        .attr("d", lineGen(s.expected))
        .attr("fill", "none")
        .attr("stroke", col)
        .attr("stroke-width", 1.6)
        .attr("stroke-dasharray", "5 4")
        .attr("opacity", 0.85);
      labels.push({ y0: y(s.expected.at(-1)), text: `${code} expected`, color: col, dim: true, order: 1 });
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
    labels.push({ y0: y(s.actual.at(-1)), text: code, color: col, order: 0 });

    // curated turning points
    sg.selectAll("circle.tp")
      .data(d.turning_points.filter((t) => t.club === code))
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
        showTip(code, sg.selectAll("circle.dot-hit").nodes().indexOf(ev.currentTarget), false);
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

    // points deductions (not part of the half-time table)
    if (state.view !== "ht") {
      for (const mk of adjustmentMarks(c)) {
        const cx = x(mk.i + 1);
        const cy = y(s.actual[mk.i]);
        const above = cy - 16 > L.m.top;
        const by = above ? cy - 16 : cy + 16;
        const badge = sg
          .append("g")
          .attr("class", "adj-mark")
          .attr("tabindex", 0)
          .attr("role", "button")
          .attr("aria-label", adjText(c, mk, true))
          .attr("transform", `translate(${cx},${by})`);
        badge
          .append("line")
          .attr("y1", above ? 7 : -7)
          .attr("y2", above ? 13 : -13)
          .attr("stroke", "#fff")
          .attr("stroke-width", 1);
        badge
          .append("rect")
          .attr("x", -15)
          .attr("y", -8)
          .attr("width", 30)
          .attr("height", 15)
          .attr("rx", 4)
          .attr("fill", mk.change < 0 ? "#FF5A6E" : "#3DDC97");
        badge
          .append("text")
          .attr("text-anchor", "middle")
          .attr("dy", "0.33em")
          .attr("fill", BG)
          .attr("font-size", 10.5)
          .attr("font-weight", 800)
          .text(signed(mk.change));
        const open = (pinned) => () => showNote(adjText(c, mk, false), cx, by, pinned);
        badge
          .on("pointerenter", (ev) => ev.pointerType !== "touch" && open(false)())
          .on("pointerleave", (ev) => ev.pointerType !== "touch" && !state.pinned && hideTip())
          .on("click", (ev) => {
            ev.stopPropagation();
            open(true)();
          })
          .on("focus", open(true))
          .on("blur", hideTip);
      }
    }
  }

  // zone labels above the lines, on a backing so lines never hide them
  if (showBands) {
    zoneLabel(g, L.m.left + 4, y(0.5) + 4, `CHAMPIONS LEAGUE (TOP ${d.cl_places})`, "#9DB8E0");
    zoneLabel(g, L.m.left + 4, y(20.5) - 18, "RELEGATION", "#E39AAA");
  }

  // end labels: every club keeps its label; crowded labels are spread out with a short leader line
  const lg = g.append("g").attr("class", "end-labels");
  spread(labels, 11, L.m.top + 4, L.m.top + L.chartH);
  for (const lb of labels) {
    if (Math.abs(lb.y - lb.y0) > 1.5) {
      lg.append("line")
        .attr("class", "leader")
        .attr("x1", x(n) + 3)
        .attr("x2", x(n) + 10)
        .attr("y1", lb.y0)
        .attr("y2", lb.y);
    }
    const t = lg
      .append("text")
      .attr("x", x(n) + 12)
      .attr("y", lb.y)
      .attr("dy", "0.35em")
      .text(lb.text);
    if (lb.grey) {
      t.attr("class", "end-label")
        .attr("data-code", lb.code)
        .on("click", (ev) => toggleClub(lb.code, ev.shiftKey || ev.metaKey || ev.ctrlKey))
        .on("pointerenter", () => setHover(lb.code))
        .on("pointerleave", () => setHover(null));
    } else {
      t.attr("fill", lb.color)
        .attr("font-size", 11)
        .attr("font-weight", lb.dim ? 600 : 800)
        .attr("opacity", lb.dim ? 0.9 : 1);
    }
  }

  g.append("circle").attr("class", "cursor-ring").attr("r", 6).attr("visibility", "hidden");

  updateHover();
  if (state.cursor) showTip(state.cursor.code, state.cursor.i, state.pinned);
}

function zoneLabel(g, x0, y0, text, color) {
  const lab = g.append("g").attr("class", "zone-label-g");
  const t = lab
    .append("text")
    .attr("class", "zone-label")
    .attr("x", x0 + 5)
    .attr("y", y0 + 7)
    .attr("dy", "0.35em")
    .attr("fill", color)
    .text(text);
  const w = t.node().getComputedTextLength?.() || text.length * 6.5;
  lab.insert("rect", "text")
    .attr("x", x0)
    .attr("y", y0)
    .attr("width", w + 10)
    .attr("height", 14)
    .attr("rx", 3)
    .attr("fill", "rgba(14,20,32,0.88)");
}

function adjText(c, mk, plain) {
  const parts = mk.items.length
    ? mk.items.map((a) => `${signed(a.points)} points, announced ${fmtDate(a.date)}: ${a.note}.`)
    : [`${signed(mk.change)} points.`];
  const head = mk.change < 0 ? "Points deduction" : "Points restored";
  if (plain) return `${c.name}: ${head.toLowerCase()} ${parts.join(" ")}`;
  return `<div class="t-head">${head}</div>${parts.map((p) => `<div>${esc(p)}</div>`).join("")}
    <div class="t-sub">In the table from match ${mk.i + 1}. Both lines include it.</div>`;
}

function xTickValues(n) {
  return [1, 5, 10, 15, 20, 25, 30, 35, n].filter((v, i, a) => v <= n && a.indexOf(v) === i);
}

function renderFate() {
  const d = state.data;
  const L = layout();
  const n = d.rounds;
  const x = scaleLinear()
    .domain([1, n])
    .range([L.m.left, L.m.left + L.iw]);
  fsvg.attr("viewBox", `0 0 ${L.width} ${L.fateH}`).attr("height", L.fateH);
  fsvg.selectAll("*").remove();
  const head = $("fate-head");

  const c = state.focus ? club(state.focus) : null;
  head.innerHTML = c
    ? `<b>${c.code}: chances after each match</b> <span>(our simulation from match odds, 10,000 runs)</span>`
    : "<b>Chances strip</b> <span>pick a club to see how its chances of a Champions League place and of relegation moved</span>";

  const lanes = [
    { key: "p_top", state: "top_state", label: `CHAMPIONS LEAGUE PLACE (TOP ${d.cl_places})`, fill: "#4F8BE8", stroke: "#8DB8FF", text: "#A9C8FF" },
    { key: "p_rel", state: "rel_state", label: "RELEGATION", fill: "#E0485D", stroke: "#FF8595", text: "#FF9EAB" },
  ];
  const xs = (i) => x(Math.min(i + 1, n));
  const ext = (arr) => arr.concat([arr.at(-1)]);
  const defs = fsvg.append("defs");
  defs
    .append("pattern")
    .attr("id", "rough")
    .attr("width", 6)
    .attr("height", 6)
    .attr("patternUnits", "userSpaceOnUse")
    .attr("patternTransform", "rotate(45)")
    .append("rect")
    .attr("width", 3)
    .attr("height", 6)
    .attr("fill", BG)
    .attr("opacity", 0.75);

  lanes.forEach((ln, k) => {
    const top = 22 + k * (L.lane + L.laneGap);
    const fy = scaleLinear()
      .domain([0, 1])
      .range([top + L.lane, top]);
    const lg = fsvg.append("g").attr("class", `lane lane-${ln.key}`);
    for (const t of [0, 1]) {
      lg.append("line")
        .attr("class", "gridline")
        .attr("x1", L.m.left)
        .attr("x2", L.m.left + L.iw)
        .attr("y1", fy(t))
        .attr("y2", fy(t));
      lg.append("text")
        .attr("class", "tick")
        .attr("x", L.m.left - 8)
        .attr("y", fy(t))
        .attr("dy", "0.35em")
        .attr("text-anchor", "end")
        .text(`${t * 100}%`);
    }
    if (c) {
      const vals = c[ln.key];
      lg.append("path")
        .attr(
          "d",
          area()
            .curve(curveStepAfter)
            .x((_, i) => xs(i))
            .y0(fy(0))
            .y1((v) => fy(v))(ext(vals)),
        )
        .attr("fill", ln.fill)
        .attr("opacity", 0.45);
      lg.append("path")
        .attr(
          "d",
          line()
            .curve(curveStepAfter)
            .x((_, i) => xs(i))
            .y((v) => fy(v))(ext(vals)),
        )
        .attr("fill", "none")
        .attr("stroke", ln.stroke)
        .attr("stroke-width", 1.6);
      lg.append("text")
        .attr("class", "fate-end")
        .attr("x", x(n) + 8)
        .attr("y", fy(vals.at(-1)))
        .attr("dy", "0.35em")
        .attr("fill", ln.text)
        .text(`final ${pct(vals.at(-1), c[ln.state].at(-1))}`);
      // early matches: shaded as rough
      lg.append("rect")
        .attr("x", x(1))
        .attr("width", xs(EARLY) - x(1))
        .attr("y", top)
        .attr("height", L.lane)
        .attr("fill", "rgba(255,255,255,0.06)");
      lg.append("rect")
        .attr("x", x(1))
        .attr("width", xs(EARLY) - x(1))
        .attr("y", top)
        .attr("height", L.lane)
        .attr("fill", "url(#rough)");
    }
    const lab = lg
      .append("text")
      .attr("class", "lane-label")
      .attr("x", c ? xs(EARLY) + 6 : L.m.left + 4)
      .attr("y", top - 6)
      .attr("fill", ln.text);
    lab.text(ln.label);
  });

  // x axis + early label
  const axisY = 22 + 2 * L.lane + L.laneGap + 16;
  fsvg
    .append("g")
    .attr("class", "axis")
    .selectAll("text")
    .data(xTickValues(n))
    .join("text")
    .attr("x", (t) => x(t))
    .attr("y", axisY)
    .attr("text-anchor", "middle")
    .text((t) => t);
  fsvg
    .append("text")
    .attr("class", "axis-title")
    .attr("x", L.m.left)
    .attr("y", axisY + 18)
    .text("MATCHES PLAYED");
  if (c) {
    fsvg
      .append("text")
      .attr("class", "early-label")
      .attr("x", (x(1) + xs(EARLY)) / 2)
      .attr("y", 22 - 9)
      .attr("dy", "0.35em")
      .attr("text-anchor", "middle")
      .text("early, rough");

    fsvg
      .selectAll("rect.fate-hit")
      .data(c.p_top)
      .join("rect")
      .attr("class", "fate-hit")
      .attr("x", (_, i) => xs(i) - (x(2) - x(1)) / 2)
      .attr("width", x(2) - x(1))
      .attr("y", 22)
      .attr("height", 2 * L.lane + L.laneGap)
      .attr("fill", "transparent")
      .on("pointerenter", (ev) => {
        if (ev.pointerType === "touch") return;
        showTip(c.code, fsvg.selectAll("rect.fate-hit").nodes().indexOf(ev.currentTarget), false, true);
      })
      .on("pointerleave", (ev) => ev.pointerType !== "touch" && !state.pinned && hideTip())
      .on("click", (ev) => {
        ev.stopPropagation();
        showTip(c.code, fsvg.selectAll("rect.fate-hit").nodes().indexOf(ev.currentTarget), true, true);
      });
  }
}

function setHover(code) {
  state.hover = code;
  updateHover();
}

function updateHover() {
  const code = state.hover;
  svg.selectAll(".greys .club-line, .end-label").classed("hot", function () {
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
  const games = `${i + 1} game${i ? "s" : ""} each`;
  const tp = state.data.turning_points.find((t) => t.club === code && t.round === i + 1);
  const { col, ink } = colourOf(code);
  return `
    <div class="t-head"><span class="mini-pill" style="--c:${col};--ink:${ink}">${c.code}</span>
      Match ${i + 1}</div>
    <div class="t-sub">${fmtDate(c.date[i])} · ${venue} vs ${esc(opp ? opp.name : c.opp[i])}</div>
    <div><span class="t-res ${resCls}">${res} ${gf}–${ga}</span>${ht ? " at half-time" : ""}
      · ${won} pt${won === 1 ? "" : "s"}</div>
    <div>${ht ? "Half-time table" : "After it"}: <b>${ordinal(pos)}</b> after ${games}, ${pts} pts</div>
    ${ht ? "" : `<div class="t-sub">Market-expected points from this match: ${xp.toFixed(1)}</div>`}
    <div class="t-sub">Our simulation: top ${state.data.cl_places} ${pct(c.p_top[i], c.top_state[i])} · relegation ${pct(c.p_rel[i], c.rel_state[i])}${
      i < EARLY ? " (early, rough)" : ""
    }</div>
    ${tp ? `<div style="margin-top:4px">${esc(tp.note)}</div>` : ""}`;
}

function placeTip(xPos, yPos) {
  // xPos, yPos in chart-wrap pixels; keep the tooltip inside the visible part of the scrolled chart
  const wrap = $("chart-wrap");
  const sc = $("chart-scroll");
  const tw = tip.offsetWidth;
  const th = tip.offsetHeight;
  const visL = sc.scrollLeft + 4;
  const visR = sc.scrollLeft + Math.min(sc.clientWidth, wrap.clientWidth) - 4;
  let left = xPos + 14;
  if (left + tw > visR) left = xPos - tw - 14;
  if (left < visL) left = Math.max(visL, visR - tw);
  let top = yPos - th / 2;
  if (left <= xPos && left + tw >= xPos) top = yPos - th - 14 >= 4 ? yPos - th - 14 : yPos + 14;
  top = Math.max(4, Math.min(top, wrap.clientHeight - th - 4));
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}

function showTip(code, i, pinned, fromFate = false) {
  if (i < 0 || !state.data) return;
  state.cursor = { code, i };
  state.pinned = pinned;
  tip.innerHTML = tipHtml(code, i);
  tip.hidden = false;
  const L = layout();
  const n = state.data.rounds;
  const scale = $("chart-wrap").clientWidth / L.width || 1;
  const xPos = (L.m.left + (L.iw * i) / (n - 1)) * scale;
  const dot = svg.select(`.sel[data-code="${code}"]`).selectAll("circle.dot").nodes()[i];
  const yDot = dot ? +dot.getAttribute("cy") : L.m.top + 20;
  if (dot) {
    svg.select(".cursor-ring").attr("cx", xPos / scale).attr("cy", yDot).attr("stroke", colourOf(code).col)
      .attr("visibility", "visible");
  }
  const yPos = fromFate ? $("fate").offsetTop + 40 : yDot * scale;
  placeTip(xPos, yPos);
}

function showNote(html, cx, cy, pinned) {
  const L = layout();
  const scale = $("chart-wrap").clientWidth / L.width || 1;
  state.pinned = pinned;
  tip.innerHTML = html;
  tip.hidden = false;
  placeTip(cx * scale, cy * scale);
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
      <p>The dashed line shows where the club would have stood if every match had earned the points
      the market (pre-match odds) expected.</p>`;
    return;
  }
  const c = club(state.focus);
  const cols = selectionColours();
  const { col, ink } = cols.get(c.code);
  const n = d.rounds - 1;
  const res = c.gf.map((g, i) => (g > c.ga[i] ? "W" : g === c.ga[i] ? "D" : "L"));
  const count = (r) => res.filter((x) => x === r).length;
  const adj = d.adjustments.filter((a) => a.club === c.code);
  const adjTotal = c.adj.at(-1);
  const vs = Math.round(c.pts[n] - c.xpts[n]);
  const goals = c.gf.reduce((a, b) => a + b, 0);
  const sot = c.sot.reduce((a, b) => a + b, 0);
  const best = Math.min(...c.pos);
  const worst = Math.max(...c.pos);
  const pill = (code) => {
    const k = club(code);
    const kc = cols.get(code);
    return `<button type="button" class="club-pill" data-focus="${code}" aria-pressed="${code === c.code}"
      style="--c:${kc.col};--ink:${kc.ink}" title="${esc(k.name)}">${code}</button>`;
  };
  const tps = d.turning_points.filter((t) => t.club === c.code);
  const caption =
    state.view === "ht"
      ? "Chart: positions if every game had ended at the half-time score. This card shows full-time figures."
      : "Dashed line: where the club would have stood if every match had earned the points the market expected.";
  card.innerHTML = `
    ${state.selected.length > 1 ? `<div class="focus-tabs" role="group" aria-label="Show club">${state.selected.map(pill).join("")}</div>` : ""}
    <div class="card-head">
      <span class="code-pill" style="--c:${col};--ink:${ink}">${c.code}</span>
      <div><div class="club-name">${esc(c.name)}</div><div class="club-season">${d.season} season</div></div>
    </div>
    <dl class="stats">
      <div class="stat"><dt>Final position</dt><dd>${ordinal(c.pos[n])}</dd></div>
      <div class="stat"><dt>Points</dt><dd>${c.pts[n]}</dd></div>
      <div class="stat"><dt>Market-expected points</dt><dd style="color:var(--mut)">${Math.round(c.xpts[n])}</dd></div>
      <div class="stat"><dt>Vs market expectation</dt><dd class="big ${vs > 0 ? "pos-good" : vs < 0 ? "pos-bad" : ""}">${signed(vs)}</dd></div>
      <div class="stat"><dt>Goal difference</dt><dd>${signed(c.gd[n])}</dd></div>
      <div class="stat"><dt>Best / worst position</dt><dd>${best} / ${worst}</dd></div>
      <div class="stat"><dt>Shots on target that went in</dt><dd>${sot ? Math.round((100 * goals) / sot) : 0}%</dd></div>
    </dl>
    <div class="form-title">FORM, OLDEST → NEWEST</div>
    <div class="form" role="img" aria-label="Results from first to last match: ${res.join(" ")}">
      ${res.map((r, i) => `<span class="${r}" title="Match ${i + 1}: ${r} ${c.gf[i]}–${c.ga[i]} vs ${c.opp[i]}"></span>`).join("")}
    </div>
    <div class="wdl"><span><b class="W">W</b> ${count("W")}</span><span><b class="D">D</b> ${count("D")}</span><span><b class="L">L</b> ${count("L")}</span></div>
    ${
      adjTotal
        ? `<p class="note adj-note">Points include a deduction of ${Math.abs(adjTotal)} (${adj
            .map((a) => `${signed(a.points)} on ${fmtDate(a.date)}`)
            .join("; ")}), marked on the line. Market-expected points include it too, so
            "vs market expectation" is the difference made on the pitch.</p>`
        : ""
    }
    ${
      tps.length
        ? `<div class="form-title">TURNING POINTS</div><ul class="tp-list">${tps
            .map((t) => `<li>Match ${t.round}: ${esc(t.note)} <a href="${esc(t.source)}" rel="noopener">source</a></li>`)
            .join("")}</ul>`
        : ""
    }
    <p class="note">${caption}</p>`;
  card.querySelectorAll("[data-focus]").forEach((b) =>
    b.addEventListener("click", () => {
      state.focus = b.dataset.focus;
      state.cursor = null;
      hideTip();
      render();
      announce();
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
  $("chart").addEventListener("blur", (e) => {
    if (state.pinned && !$("chart").contains(e.relatedTarget)) hideTip();
  });
  // tap elsewhere closes a pinned tooltip
  document.addEventListener("click", (e) => {
    if (state.pinned && !e.target.closest(".dot-hit, .fate-hit, .adj-mark")) {
      state.cursor = null;
      hideTip();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.selected.length && document.activeElement !== $("chart")) clearSelection();
  });

  // author popover: toggle, close on outside click / Escape
  const authorBtn = $("author-btn");
  const authorPop = $("author-pop");
  const setAuthor = (open) => {
    authorBtn.setAttribute("aria-expanded", String(open));
    authorPop.hidden = !open;
  };
  authorBtn.addEventListener("click", () => setAuthor(authorPop.hidden));
  document.addEventListener("click", (e) => {
    if (!authorPop.hidden && !e.target.closest(".author")) setAuthor(false);
  });
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && !authorPop.hidden) {
        e.stopImmediatePropagation();
        setAuthor(false);
        authorBtn.focus();
      }
    },
    true,
  );

  // links to another season / club (e.g. a shared URL) while the page is open
  window.addEventListener("hashchange", async () => {
    const h = readHash();
    if (h.view && VIEWS[h.view]) state.view = h.view;
    state.selected = h.clubs.slice(0, MAX_COMPARE);
    state.focus = state.selected.at(-1) ?? null;
    await loadSeason(h.season && state.seasons.includes(h.season) ? h.season : state.season);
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
    raf = requestAnimationFrame(() => {
      if (!state.data) return;
      renderChart();
      renderFate();
    });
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
