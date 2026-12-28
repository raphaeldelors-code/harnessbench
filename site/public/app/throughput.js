// throughput.js — ctx-sweep helpers and detail-only prefill/decode charts.
// The top-level Throughput view is retired; main.js redirects #/throughput to #/runs.
// These charts are mounted only by the Runs model-detail renderer.

import { node, card, NOT_RECORDED } from "./ui.js";
import { lineChart } from "./charts.js";

export const DEPTH_ORDER = ["empty", "30pct", "55pct", "80pct"];

/** A ctx-sweep is recognized by its published dataset dimension, even with null rows. */
export const isSpeedRun = (mr) => (mr?.dimensions || {}).dataset === "ctx-sweep";

/** The bench-kind axis: fast-perf (throughput sweep) vs intelligence (task runs). */
export const benchKind = (mr) =>
  mr?.bench_kind || ((mr?.dimensions || {}).dataset === "ctx-sweep" ? "fast-perf" : "intelligence");

export const depthLabel = (leg) =>
  leg == null || leg === "" ? NOT_RECORDED : leg === "empty" ? "empty" : String(leg).replace("pct", "%");

export const depthRank = (leg) => {
  const i = DEPTH_ORDER.indexOf(leg);
  return i === -1 ? DEPTH_ORDER.length : i;
};

/** Numeric peaks deliberately ignore null and non-finite telemetry. */
export const maxOf = (rows, key) => {
  const values = (Array.isArray(rows) ? rows : [])
    .map((row) => row?.[key])
    .filter((value) => typeof value === "number" && Number.isFinite(value));
  return values.length ? Math.max(...values) : null;
};

/** Stable depth ordering, with lexical and source-order tie breakers for unusual rows. */
export const sortDepthRows = (rows) =>
  (Array.isArray(rows) ? rows : [])
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const rank = depthRank(a.row?.leg) - depthRank(b.row?.leg);
      if (rank) return rank;
      const leg = String(a.row?.leg ?? "").localeCompare(String(b.row?.leg ?? ""));
      return leg || a.index - b.index;
    })
    .map(({ row }) => row);

// Keep the established visible precision used by the registered chart checks.
const fmtRate = (value) =>
  value == null
    ? NOT_RECORDED
    : Math.abs(value) >= 1000
      ? String(Math.round(value))
      : String(Math.round(value * 10) / 10);

/**
 * Attach each host before drawing: lineChart measures clientWidth during fit().
 * lineChart supplies both the registered canvas label and its exact DOM value table;
 * an all-null series therefore remains visible as Not recorded without a curve.
 */
export function speedCharts(mount, mr, rows) {
  const sorted = sortDepthRows(rows);
  const xs = sorted.map((row) => depthLabel(row?.leg));
  const label = mr.model?.slug || mr.id || "model";
  const draw = (title, note, key, ariaLabel) => {
    const host = node("div", { className: "chart-host" });
    mount.append(card(title, note, host));
    if (!xs.length) {
      host.append(node("p", { text: NOT_RECORDED }));
      return;
    }
    lineChart(host, {
      ariaLabel,
      xs,
      series: [{ label, values: sorted.map((row) => row?.[key]) }],
      format: fmtRate,
      rowLabel: "Depth",
    });
  };
  draw(
    "Prefill speed vs. context depth",
    "tok/s — higher is better",
    "pp",
    "Prefill speed vs. context depth (tok/s), one line per model",
  );
  draw(
    "Decode speed vs. context depth",
    "tok/s — higher is better",
    "tps",
    "Decode speed vs. context depth (tok/s), one line per model",
  );
}
