// throughput.js — retained fast-perf renderers for Runs model-detail branches.
// The top-level view is retired: #/throughput redirects to #/runs in main.js.
// Prefill and decode speed vs. context depth, one line per model, read from the
// ctx-depth sweep rounds (site.model_runs whose dimensions.dataset === "ctx-sweep").
// Visual-first (DESIGN_RULES): two charts + an honest fineprint — no pickers, no
// coverage matrix; exact per-depth numbers live in each round's detail table.

import { node, card, noRuns } from "./ui.js";
import { lineChart } from "./charts.js";

const DEPTH_ORDER = ["empty", "30pct", "55pct", "80pct"];

/** A speed run is a model-lane round whose dataset marks the ctx-depth sweep. */
export const isSpeedRun = (mr) => (mr?.dimensions || {}).dataset === "ctx-sweep";

/** The bench-kind axis: fast-perf (throughput sweep) vs intelligence (task runs). */
export const benchKind = (mr) =>
  mr?.bench_kind ||
  ((mr?.dimensions || {}).dataset === "ctx-sweep" ? "fast-perf" : "intelligence");

export const depthLabel = (leg) =>
  leg === "empty" ? "empty" : String(leg).replace("pct", "%");

const depthRank = (leg) => {
  const i = DEPTH_ORDER.indexOf(leg);
  return i === -1 ? DEPTH_ORDER.length : i;
};

export { DEPTH_ORDER, depthRank };

/** The fast-perf rounds, one per model slug (alphabetical; newest wins on a repeat). */
function speedRuns(site) {
  const seen = new Set();
  const out = [];
  for (const mr of site.model_runs || []) {
    if (!isSpeedRun(mr)) continue;
    const slug = (mr.model || {}).slug || mr.id;
    if (seen.has(slug)) continue;
    seen.add(slug);
    out.push(mr);
  }
  return out.sort((a, b) =>
    String((a.model || {}).slug || a.id).localeCompare(String((b.model || {}).slug || b.id)),
  );
}

/** depth -> {pp, tps} means over reps (ctx rounds are one rep per cell). */
function depthSeries(mr) {
  const byDepth = new Map();
  for (const r of mr.rows || []) {
    if (!byDepth.has(r.leg)) byDepth.set(r.leg, { pp: [], tps: [] });
    const e = byDepth.get(r.leg);
    if (r.pp != null) e.pp.push(r.pp);
    if (r.tps != null) e.tps.push(r.tps);
  }
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const res = new Map();
  for (const [d, e] of byDepth) res.set(d, { pp: mean(e.pp), tps: mean(e.tps) });
  return res;
}

const fmtRate = (v) =>
  v == null
    ? "–"
    : Math.abs(v) >= 1000
      ? String(Math.round(v))
      : String(Math.round(v * 10) / 10);

export function renderThroughput(mount, { site }) {
  mount.append(
    node("header", { className: "view-head" }, [
      node("h1", { text: "Throughput" }),
      node("p", {
        className: "view-sub",
        text: "Prefill and decode speed vs. context depth — the fast-perf lane: one request at a time, every number from the backend's own timings.",
      }),
    ]),
  );
  const runs = speedRuns(site);
  if (!runs.length) {
    mount.append(
      noRuns("No fast-perf throughput rounds yet — a ctx-depth sweep fills this view."),
    );
    return;
  }
  // canonical depth axis: known depths in order, then any extras alphabetically
  const depthSet = new Set();
  for (const mr of runs) for (const r of mr.rows || []) depthSet.add(r.leg);
  const depths = [
    ...DEPTH_ORDER.filter((d) => depthSet.has(d)),
    ...[...depthSet].filter((d) => !DEPTH_ORDER.includes(d)).sort(),
  ];
  const xs = depths.map(depthLabel);
  const models = runs.map((mr) => {
    const m = mr.model || {};
    const ds = depthSeries(mr);
    return {
      mr,
      label: [m.slug || mr.id, m.quant].filter(Boolean).join(" · "),
      pp: depths.map((d) => (ds.get(d) ? ds.get(d).pp : null)),
      tps: depths.map((d) => (ds.get(d) ? ds.get(d).tps : null)),
    };
  });
  // attach-then-draw: the chart host must be in the laid-out DOM before lineChart's
  // fit() reads clientWidth, or the canvas falls back to the 320px default width.
  const chartCard = (title, note, key, aria) => {
    const host = node("div", { className: "chart-host" });
    mount.append(card(title, note, host));
    lineChart(host, {
      ariaLabel: aria,
      xs,
      series: models.map((m) => ({ label: m.label, values: m[key] })),
      format: fmtRate,
    });
  };
  chartCard(
    "Prefill speed vs. context depth",
    "tok/s — higher is better",
    "pp",
    "Prefill speed vs. context depth (tok/s), one line per model",
  );
  chartCard(
    "Decode speed vs. context depth",
    "tok/s — higher is better",
    "tps",
    "Decode speed vs. context depth (tok/s), one line per model",
  );
  // honest fineprint: what is measured, the caveats, and the drill-down links.
  // The " · " separators between the links are load-bearing: adjacent slug links have
  // no wrap opportunity (underscores are never break points), so the whole run becomes
  // one unbreakable inline token that overflows phone viewports (smoke.py's page-level
  // horizontal-scroll gate). The separators hand the line break points.
  const links = [];
  runs.forEach((mr, i) => {
    if (i > 0) links.push(" · ");
    links.push(
      node("a", {
        href: `#/runs/${encodeURIComponent(mr.id)}`,
        text: (mr.model || {}).slug || mr.id,
      }),
    );
  });
  mount.append(
    node("p", { className: "muted fineprint" }, [
      `Models: ${models.map((m) => m.label).join(", ")}. Depths: ${xs.join(", ")}. `,
      "One rep per cell — below the ≥3-rep noise floor, so these carry verdict INFO: read the shape of the curve, not the decimals. ",
      "The “empty” cell is the first request after a cold load; prefill at deeper cells is incremental (the shared prefix is served from KV cache, so it is not a cold full-prompt number). ",
      "Exact per-depth numbers: ",
      ...links,
    ]),
  );
}
