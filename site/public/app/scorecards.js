// scorecards.js — compact harness system rows. Each row keeps the complete resolved
// phrase, its denominator, units, and caveats; there is no cross-lane ranking.

import {
  node,
  kv,
  fmtInt,
  fmtResolved,
  smallSampleCI,
  fmtWall,
  fmtTokens,
  fmtNum,
  tokenTotal,
  systemLabel,
  NOT_RECORDED,
} from "./ui.js";

const runHref = (r) =>
  `#/runs/${encodeURIComponent(r.run.id)}${r.multi && r.leg ? `?leg=${encodeURIComponent(r.leg)}` : ""}`;

function caveatsFor(r) {
  const stats = r.stats;
  const parts = [];
  for (const [key, label] of [["unresolved", "unresolved"], ["empty", "empty"], ["partial", "partial"]])
    if (stats[key] != null) parts.push(`${fmtInt(stats[key])} ${label}`);
  if (r.n && r.n <= 40) parts.push(smallSampleCI(r.x, r.n) || `n=${fmtInt(r.n)} small sample`);
  const cap = r.run.versions?.per_instance_timeout_s;
  if (cap != null) {
    let hits = 0;
    let recorded = 0;
    for (const w of (r.run.windows || {})[r.leg] || []) {
      if (w.inst === "ALL" || w.wall_s == null) continue;
      recorded++;
      if (w.wall_s >= cap) hits++;
    }
    if (recorded) parts.push(`${hits} of ${recorded} task walls hit the ${fmtInt(cap)} s cap`);
  }
  return parts.length ? parts.join("; ") : "No additional caveat recorded";
}

function scoreCard(r) {
  const stats = r.stats;
  const result = fmtResolved(r.x, r.n);
  const resolvedText = result === NOT_RECORDED ? result : `${result} resolved`;
  const emptyOnly = r.x === 0 && r.n > 0 && stats.unresolved === 0 && stats.empty === r.n;
  const emoji = r.x == null || r.n == null || !r.n || emptyOnly
    ? "⚠️"
    : r.x === r.n ? "✅" : r.x > 0 ? "⚠️" : "❌";
  const efficiency = stats.resolved_per_gpu_h;
  const efficiencyTitle = efficiency == null || stats.wall_s == null
    ? "resolved/GPU-h — Not recorded"
    : `${fmtInt(r.x)} resolved ÷ ${(stats.wall_s / 3600).toFixed(2)} GPU-h`;
  const tokens = tokenTotal(stats);
  return node("article", {
    className: "scard",
    "data-run-id": r.run.id,
    "data-leg": r.leg || null,
    "data-resolved": r.x == null ? NOT_RECORDED : String(r.x),
    "data-n-instances": r.n == null ? NOT_RECORDED : String(r.n),
  }, [
    node("div", { className: "scard__head" }, [
      node("h3", { className: "scard__sys" }, [
        node("a", { className: "target-link", href: runHref(r), translate: "no", title: r.run.id, text: systemLabel(r.run, r.leg) }),
      ]),
      node("span", { className: "scard__date", text: r.run.date || NOT_RECORDED }),
    ]),
    node("p", { className: "scard__result" }, [
      node("span", { text: emoji, "aria-hidden": "true" }),
      ` ${resolvedText}`,
    ]),
    node("p", { className: "scard__caveat", text: caveatsFor(r) }),
    kv([
      ["Wall", fmtWall(stats.wall_s)],
      ["resolved/GPU-h", fmtNum(efficiency)],
      ["Tokens", fmtTokens(tokens)],
    ]),
    node("p", { className: "scard__detail", title: efficiencyTitle }, [
      `Run ${r.run.id} · open the detail for per-instance evidence and raw files.`,
    ]),
  ]);
}

/** One full-width ledger row per published harness run × leg. */
export function scorecards(rows) {
  return node("section", { className: "sc-section", "aria-label": "Harness system results" }, [
    node("div", { className: "sect-head" }, [
      node("h2", { text: "Harness system rows" }),
      node("span", { className: "sect-note", text: "complete phrases and attached caveats; no cross-lane ranking" }),
    ]),
    node("div", { className: "sc-grid" }, rows.map(scoreCard)),
  ]);
}
