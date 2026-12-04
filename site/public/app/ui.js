// ui.js — the small markup helpers every view reuses: the card frame, the key/value block, the
// scrolling table, the per-instance verdict codes, and the number formatters. One definition so
// every screen measures and labels things the same way.

import { node } from "./main.js";

export const CODE = { R: "resolved", P: "partial credit", U: "unresolved", E: "empty patch" };
export const CELL_CLASS = { R: "icell icell--r", P: "icell", U: "icell icell--u", E: "icell icell--e" };

export const allRuns = (site) => [...(site.runs || []), ...(site.model_runs || [])];
export const modelName = (r) => (typeof r.model === "string" ? r.model : (r.model || {}).slug || "?");
export const split = (v) => (v ? String(v).split(",").filter(Boolean) : []);
export const fmtInt = (v) => (v == null ? "–" : Math.round(v).toLocaleString("en-US"));
export const fmtWall = (s) =>
  s == null ? "–" : s >= 3600 ? `${(s / 3600).toFixed(1)} h` : `${(s / 60).toFixed(1)} min`;

/** A card: heading row (title + optional muted note) and one body. */
export const card = (title, note, body) =>
  node("section", { className: "card" }, [
    node("div", { className: "card__head" }, [
      node("h2", { className: "chart__title", text: title }),
      note ? node("span", { className: "card__note", text: note }) : null,
    ]),
    body,
  ]);

/** A key/value grid; rows with null/undefined/"" values are dropped, not rendered empty. */
export const kv = (rows) =>
  node(
    "dl",
    { className: "kv" },
    rows
      .filter(([, v]) => v !== null && v !== undefined && v !== "")
      .flatMap(([k, v]) => [node("dt", { text: k }), node("dd", { text: String(v) })]),
  );

/** A table that scrolls inside its own frame; string cells get the numeric style. */
export function table(head, rows) {
  const cell = (c) => (c && c.nodeType ? node("td", {}, [c]) : node("td", { className: "num", text: c }));
  return node("div", { className: "table-wrap" }, [
    node("table", {}, [
      node("thead", {}, [node("tr", {}, head.map((h) => node("th", { text: h })))]),
      node("tbody", {}, rows.map((r) => node("tr", {}, r.map(cell)))),
    ]),
  ]);
}
