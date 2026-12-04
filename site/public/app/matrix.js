// matrix.js — the coverage matrix (harnesses down the side, models across the top, one square
// for every pair this rig has actually measured) and the rig timeline (generations, runs and
// config-fingerprint changes on one date axis). Both are plain SVG, no chart library.
//
// A square's darkness is recency (the newest run in that cell), its hatch is the
// pre-standard tag, and its number is how many runs cover the pair. It is the site's first
// screen because it answers "what do we know?" before any number is compared: an empty
// square is a question nobody has asked yet, and a hatched one is a number that cannot be
// compared to anything new.

import { navigate } from "./state.js";

const NS = "http://www.w3.org/2000/svg";
const CELL = 40;
const ROW_H = 26;
const LABEL_W = 118;
const FAINT = 0.16;
const DARK = 0.72;

function svg(tag, attrs = {}, kids = []) {
  const made = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value !== null && value !== undefined) made.setAttribute(key, String(value));
  }
  for (const kid of [].concat(kids)) {
    if (kid) made.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return made;
}

/**
 * One entry per (run, harness) pair a run actually covers.
 *
 * A harness-lane run covers one model with several harnesses; a model-lane run covers one
 * model with the harness it was run through — or "none", for a speed-only round, which is a
 * real column of the matrix rather than a blank.
 */
export function entries(runs = [], modelRuns = []) {
  const out = [];
  for (const run of runs) {
    for (const harness of Object.keys(run.harnesses || {})) {
      out.push({
        harness,
        model: run.model,
        date: run.date,
        id: run.id,
        kind: "harness",
        standard: run.standard,
        fingerprint: (run.dimensions || {}).config_fingerprint,
      });
    }
  }
  for (const run of modelRuns) {
    const dims = run.dimensions || {};
    out.push({
      harness: dims.harness || "none",
      model: (run.model || {}).slug || "?",
      date: run.date,
      id: run.id,
      kind: "model",
      standard: run.standard,
      fingerprint: dims.config_fingerprint,
    });
  }
  return out;
}

// a cell key that no harness or model slug can collide with
const keyFor = (harness, model) => `${harness}\u0000${model}`;

/** Cells keyed by harness + model, plus the row and column order to draw them in. */
export function coverage(list) {
  const cells = new Map();
  const harnesses = new Map();
  const models = new Map();
  for (const entry of list) {
    const key = keyFor(entry.harness, entry.model);
    const cell = cells.get(key) || { count: 0, newest: "", legacy: 0, v2: 0, kinds: new Set() };
    cell.count += 1;
    if (entry.date > cell.newest) cell.newest = entry.date;
    cell[entry.standard === "v2" ? "v2" : "legacy"] += 1;
    cell.kinds.add(entry.kind);
    cells.set(key, cell);
    harnesses.set(entry.harness, (harnesses.get(entry.harness) || 0) + 1);
    models.set(entry.model, (models.get(entry.model) || 0) + 1);
  }
  // house style: the busiest rows and columns come first, ties broken by name
  const order = (tally) =>
    [...tally.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map((entry) => entry[0]);
  return { cells, rows: order(harnesses), cols: order(models) };
}

function shade(cell, oldest, newest) {
  if (!cell.count) return FAINT;
  if (cell.newest === newest) return DARK;
  const span = Math.max(1, (Date.parse(newest) - Date.parse(oldest)) / 86400000);
  const age = (Date.parse(newest) - Date.parse(cell.newest)) / 86400000;
  return DARK - (DARK - FAINT) * Math.min(1, age / span);
}

function shortLabel(text, max) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function cellLabel(harness, model, cell) {
  const standard = cell.v2 && cell.legacy ? "mixed standards" : cell.v2 ? "current standard" : "pre-standard";
  return (
    `${harness} against ${model}: ${cell.count} run${cell.count === 1 ? "" : "s"}, ` +
    `newest ${cell.newest}, ${standard}`
  );
}

/** Draw the matrix into `el`. `onCell` decides what a click means (the Runs view, by default). */
export function renderMatrix(el, list, onCell) {
  el.replaceChildren();
  if (!list.length) return null;
  const { cells, rows, cols } = coverage(list);
  const dates = list.map((entry) => entry.date).sort();
  const [oldest, newest] = [dates[0], dates[dates.length - 1]];

  const colLabels = cols.map((name) => shortLabel(name, 26));
  const band = Math.min(190, Math.max(...colLabels.map((name) => name.length)) * 5.9 + 14);
  const width = LABEL_W + cols.length * CELL;
  const height = band + rows.length * ROW_H;

  const root = svg("svg", {
    viewBox: `0 0 ${width} ${height}`,
    width: width,
    height: height,
    style: `min-width:${width}px`,
    role: "group",
    "aria-label": `Coverage matrix: ${rows.length} harnesses by ${cols.length} models, ${cells.size} of ${
      rows.length * cols.length
    } pairs measured, ${dates[0]} to ${newest}`,
  });
  root.append(
    svg(
      "defs",
      {},
      svg(
        "pattern",
        { id: "hatch", width: 6, height: 6, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" },
        svg("line", { x1: 0, y1: 0, x2: 0, y2: 6, stroke: "var(--ink-3)", "stroke-width": 2, opacity: 0.55 }),
      ),
    ),
  );

  cols.forEach((model, j) => {
    const cx = LABEL_W + j * CELL + CELL / 2;
    const label = svg("g", {});
    label.append(
      svg(
        "text",
        {
          transform: `translate(${cx} ${band - 8}) rotate(-90)`,
          "text-anchor": "start",
          "dominant-baseline": "middle",
        },
        colLabels[j],
      ),
      // the column label is shortened; the full model slug is one hover away
      svg("title", {}, model),
    );
    root.append(label);
  });

  rows.forEach((harness, i) => {
    const y = band + i * ROW_H;
    root.append(
      svg(
        "text",
        { x: LABEL_W - 8, y: y + ROW_H / 2, "text-anchor": "end", "dominant-baseline": "middle" },
        shortLabel(harness, 18),
      ),
    );
    cols.forEach((model, j) => {
      const cell = cells.get(keyFor(harness, model));
      const x = LABEL_W + j * CELL;
      const box = { x: x + 2, y: y + 2, width: CELL - 4, height: ROW_H - 4, rx: 4 };
      if (!cell) {
        root.append(svg("rect", { ...box, fill: "var(--surface-2)" }));
        return;
      }
      // a cell that only one lane ever filled keeps that lane when it drills in
      const lane = cell.kinds.size === 1 ? [...cell.kinds][0] : "";
      const go = () => (onCell || defaultCell)(harness, model, lane);
      const cellGroup = svg("g", {
        class: "cell",
        tabindex: "0",
        role: "link",
        "aria-label": cellLabel(harness, model, cell),
      });
      cellGroup.append(
        svg("rect", { ...box, fill: "var(--accent)", "fill-opacity": shade(cell, oldest, newest).toFixed(3) }),
      );
      if (cell.legacy) {
        cellGroup.append(svg("rect", { ...box, fill: "url(#hatch)" }));
      }
      cellGroup.append(
        svg(
          "text",
          { class: "count", x: x + CELL / 2, y: y + ROW_H / 2, "text-anchor": "middle", "dominant-baseline": "middle" },
          cell.count,
        ),
      );
      cellGroup.addEventListener("click", go);
      cellGroup.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          go();
        }
      });
      root.append(cellGroup);
    });
  });

  el.append(root);
  return root;
}

/** A cell is a question already asked: open the runs that asked it. */
function defaultCell(harness, model, kind) {
  navigate("runs", [], { harness, model, kind });
}

/* ---------- rig timeline ------------------------------------------------------------ */

export const LANE_HUE = { harness: "var(--accent)", model: "#5b8def" };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY = 86400000;

/** A fingerprint only counts as a pin when it says something; "legacy" and blanks do not. */
const isPinned = (fp) => Boolean(fp) && fp !== "legacy" && fp !== "unknown";

const dayMs = (iso) => Date.parse(`${String(iso).slice(0, 10)}T00:00:00Z`);

function fmtDay(t) {
  const d = new Date(t);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

/** Tick times across the domain: weekly (on Mondays) when the span is short, monthly when long. */
function tickTimes(t0, t1) {
  const out = [];
  const d = new Date(t0);
  if ((t1 - t0) / DAY <= 70) {
    d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7));
    while (d.getTime() <= t1) {
      out.push(d.getTime());
      d.setUTCDate(d.getUTCDate() + 7);
    }
  } else {
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + 1);
    while (d.getTime() <= t1) {
      out.push(d.getTime());
      d.setUTCMonth(d.getUTCMonth() + 1);
    }
  }
  return out;
}

/** One dot per run: squares are the harness lane, circles the model lane, same-day runs fan out. */
function plotDots(root, runs, lane, x, laneY) {
  const byDay = new Map();
  const sorted = [...runs].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  for (const run of sorted) {
    const n = byDay.get(run.date) || 0;
    byDay.set(run.date, n + 1);
    const cx = x(dayMs(run.date));
    const cy = laneY[lane] + ((n % 3) - 1) * 9;
    const mark =
      lane === "harness"
        ? svg("rect", { x: cx - 4.5, y: cy - 4.5, width: 9, height: 9, rx: 2, fill: LANE_HUE.harness })
        : svg("circle", { cx, cy, r: 5.5, fill: LANE_HUE.model });
    mark.setAttribute("stroke", "var(--surface)");
    mark.setAttribute("stroke-width", "2");
    mark.append(
      svg("title", {}, `${run.id} — ${run.date}${run.standard !== "v2" ? " · pre-standard" : ""}`),
    );
    root.append(mark);
  }
}

/** Where each lane's config fingerprint changed between consecutive runs (pinned values only). */
function fingerprintChanges(runs) {
  const out = [];
  let prev = null;
  const sorted = [...runs].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  for (const run of sorted) {
    const fp = (run.dimensions || {}).config_fingerprint;
    if (prev !== null && isPinned(fp) && isPinned(prev) && fp !== prev) out.push({ run, from: prev, to: fp });
    if (isPinned(fp)) prev = fp;
  }
  return out;
}

/**
 * The horizontal rig timeline: generation bands on top, both lanes' runs plotted by date,
 * and a diamond on the axis wherever a lane's config fingerprint changed. It makes "the rig
 * evolves slowly" visible — one band, a scatter of dots, and no gaps worth hiding.
 */
export function renderTimeline(el, site, lane = "all") {
  el.replaceChildren();
  const gens = [...(site.generations || [])].sort((a, b) => a.generation - b.generation);
  const harnessRuns = lane === "model" ? [] : site.runs || [];
  const modelRuns = lane === "harness" ? [] : site.model_runs || [];
  const dates = [...gens.map((g) => g.effective_from), ...harnessRuns.map((r) => r.date), ...modelRuns.map((r) => r.date)];
  if (!dates.length) return null;

  const stamps = dates.map(dayMs);
  const t0 = Math.min(...stamps) - 2 * DAY;
  let t1 = Math.max(...stamps) + 5 * DAY;
  if (t1 <= t0) t1 = t0 + 7 * DAY;
  const W = 760;
  const ML = 14;
  const MR = 14;
  const laneY = { harness: 66, model: 98 };
  const axisY = 134;
  const H = 160;
  const x = (t) => ML + ((t - t0) / (t1 - t0)) * (W - ML - MR);

  const root = svg("svg", {
    viewBox: `0 0 ${W} ${H}`,
    width: W,
    height: H,
    style: `min-width:${W}px`,
    role: "group",
    "aria-label":
      `Rig timeline: ${gens.length} generation${gens.length === 1 ? "" : "s"}, ` +
      `${harnessRuns.length} harness-lane and ${modelRuns.length} model-lane runs, ` +
      `${fmtDay(Math.min(...stamps))} to ${fmtDay(Math.max(...stamps))}`,
  });

  gens.forEach((g, i) => {
    const from = dayMs(g.effective_from);
    const to = i + 1 < gens.length ? dayMs(gens[i + 1].effective_from) : t1;
    const bx = Math.max(ML, x(from));
    const bw = Math.max(4, x(Math.min(to, t1)) - bx);
    const band = svg("rect", {
      x: bx,
      y: 8,
      width: bw,
      height: 24,
      rx: 4,
      fill: "var(--accent-soft)",
      stroke: "var(--accent-line)",
    });
    band.append(svg("title", {}, `${g.id}, generation ${g.generation}, effective from ${g.effective_from}`));
    root.append(
      band,
      svg(
        "text",
        bw >= 110
          ? { x: bx + 8, y: 24, style: "font-size:11px;fill:var(--accent-ink)" }
          : { x: bx + bw + 6, y: 24, style: "font-size:11px;fill:var(--ink-2)" },
        `gen ${g.generation} · ${g.id}`,
      ),
    );
  });

  root.append(
    svg("line", { x1: ML, x2: W - MR, y1: axisY, y2: axisY, stroke: "var(--line-strong)", "stroke-width": 2 }),
  );
  for (const t of tickTimes(t0, t1)) {
    const cx = x(t);
    root.append(
      svg("line", { x1: cx, x2: cx, y1: axisY, y2: axisY + 5, stroke: "var(--line-strong)" }),
      svg("text", { x: cx, y: axisY + 17, "text-anchor": "middle", style: "font-size:10px;fill:var(--ink-3)" }, fmtDay(t)),
    );
  }

  plotDots(root, harnessRuns, "harness", x, laneY);
  plotDots(root, modelRuns, "model", x, laneY);

  for (const runs of [harnessRuns, modelRuns]) {
    for (const { run, from, to } of fingerprintChanges(runs)) {
      const cx = x(dayMs(run.date));
      const diamond = svg("path", {
        d: `M ${cx} ${axisY - 5} L ${cx + 5} ${axisY} L ${cx} ${axisY + 5} L ${cx - 5} ${axisY} Z`,
        fill: "var(--ink-2)",
      });
      diamond.append(
        svg(
          "title",
          {},
          `config fingerprint changed on ${run.date}: ${from.slice(0, 6)}… → ${to.slice(0, 6)}…`,
        ),
      );
      root.append(diamond);
    }
  }

  el.append(root);
  return root;
}
