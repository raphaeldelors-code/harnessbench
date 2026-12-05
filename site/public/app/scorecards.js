// scorecards.js — one scorecard per system (docs/DESIGN_REVIEW.md §4): medal or rank,
// big resolved % with its denominator, a flat progress bar, emoji metric rows, a
// per-task verdict strip (✅ ⚠️ ❌ ⏱️ — every cell a role="img" with a title carrying
// the task, its verdict, any cap hit and its wall time) and collapsible per-task wall
// bars. Status colors reuse the .v-* verdict vocabulary from tokens.css so colors stay
// stable across the site (DESIGN_RULES #20).

import {
  node,
  fmtInt,
  fmtResolved,
  fmtWall,
  fmtTokens,
  fmtNum,
  VERDICTS,
  systemLabel,
  tokenTotal,
} from "./ui.js";

const MEDALS = { 1: "🥇", 2: "🥈", 3: "🥉" };

const runHref = (r) =>
  `#/runs/${encodeURIComponent(r.run.id)}${r.multi && r.leg ? `?leg=${encodeURIComponent(r.leg)}` : ""}`;

/** Wall seconds for one instance of one leg, from the run's windows; null when unrecorded. */
function wallOf(r, inst) {
  for (const w of (r.run.windows || {})[r.leg] || []) if (w.inst === inst) return w.wall_s;
  return null;
}

/** The task ids of a row: the run's declared instances, else the verdict keys. */
const taskIds = (r) =>
  r.run.instances && r.run.instances.length ? r.run.instances : Object.keys(r.stats.per_instance || {});

function stripCell(r, inst) {
  const code = (r.stats.per_instance || {})[inst];
  const v = VERDICTS[code] || { label: code || "no verdict", cls: "", emoji: "?" };
  const wall = wallOf(r, inst);
  const cap = r.run.versions?.per_instance_timeout_s;
  let label = `${inst} — ${v.label}`;
  if (cap != null && wall != null && wall >= cap) label += `, hit the ${cap} s cap`;
  if (wall != null) label += `, ${fmtInt(wall)} s`;
  return node("span", {
    className: `strip__cell ${v.cls}`.trim(),
    role: "img",
    "aria-label": label,
    title: label,
    text: v.emoji || "?",
  });
}

/** Collapsible per-task wall times, flat bars scaled to max(cap, slowest); honest null when
 *  the run recorded no windows at all (nothing to show beats a fabricated bar). */
function wallsDetails(r) {
  const ids = taskIds(r);
  const walls = ids.map((inst) => wallOf(r, inst)).filter((w) => w != null);
  if (!walls.length) return null;
  const cap = r.run.versions?.per_instance_timeout_s;
  const max = Math.max(cap || 0, ...walls);
  const ul = node("ul", {}, ids.map((inst) => {
    const wall = wallOf(r, inst);
    if (wall == null) return null;
    const isCap = cap != null && wall >= cap;
    let title = `${inst} — ${fmtInt(wall)} s`;
    if (isCap) title += `, hit the ${cap} s cap`;
    return node("li", { className: isCap ? "cap" : null, title }, [
      node("span", { className: "wname", text: inst }),
      node("span", { className: "wbar", "aria-hidden": "true" }, [
        node("i", { style: `width: ${Math.max(2, Math.round((wall / max) * 100))}%` }),
      ]),
      node("span", { className: "wsec", text: `${fmtInt(wall)} s` }),
    ]);
  }));
  return node("details", { className: "walls" }, [
    node("summary", { text: `Per-task wall times (${walls.length} recorded)` }),
    ul,
  ]);
}

function scoreCard(r, rank) {
  const stats = r.stats;
  const wall = stats.wall_s;
  const ids = taskIds(r);
  const head = node("div", { className: "scard__head" }, [
    MEDALS[rank]
      ? node("span", { className: "scard__medal", text: MEDALS[rank], "aria-hidden": "true" })
      : node("span", { className: "scard__rank", text: `#${rank}` }),
    node("h3", { className: "scard__sys" }, [
      node("a", { href: runHref(r), translate: "no", title: r.run.id, text: systemLabel(r.run, r.leg) }),
    ]),
    node("div", { className: "scard__pct" }, [
      node("span", { className: "scard__pctnum", text: `${Math.round(r.pct * 100)}%` }),
      node("span", { className: "scard__pctfrac", text: fmtResolved(r.x, r.n) }),
    ]),
  ]);
  const bar = node("div", { className: "scard__bar", "aria-hidden": "true" }, [
    node("i", { style: `width: ${Math.max(2, Math.round(r.pct * 100))}%` }),
  ]);
  const metrics = node("ul", { className: "scard__metrics" }, [
    node("li", { title: `wall time — ${fmtInt(wall)} s` }, [
      node("span", { className: "scard__em", text: "⏱️", "aria-hidden": "true" }),
      node("strong", { text: fmtWall(wall) }),
      node("span", { className: "muted", text: "wall" }),
    ]),
    node("li", { title: `${r.x} resolved ÷ ${((wall || 0) / 3600).toFixed(2)} GPU-h` }, [
      node("span", { className: "scard__em", text: "⚡", "aria-hidden": "true" }),
      node("strong", { text: fmtNum(stats.resolved_per_gpu_h) }),
      node("span", { className: "muted", text: "resolved/GPU-h" }),
    ]),
    node("li", {
      title: `tokens — input ${fmtInt(stats.input_tokens)}, output ${fmtInt(stats.output_tokens)}, cache ${fmtInt(stats.cache_tokens)}`,
    }, [
      node("span", { className: "scard__em", text: "🧮", "aria-hidden": "true" }),
      node("strong", { text: fmtTokens(tokenTotal(stats)) }),
      node("span", { className: "muted", text: "tokens" }),
    ]),
  ]);
  const strip = node("div", { className: "strip", role: "group", "aria-label": "Per-task verdicts" }, ids.map((inst) => stripCell(r, inst)));
  return node("article", { className: "scard" }, [head, bar, metrics, strip, wallsDetails(r)]);
}

/** The scorecard section: one ranked card per system, in the table's order. */
export function scorecards(rows, ranks) {
  return node("section", { className: "sc-section", "aria-label": "Scorecards" }, [
    node("div", { className: "sect-head" }, [
      node("h2", { text: "The field" }),
      node("span", { className: "sect-note", text: "ranked by resolved %, one card per system" }),
    ]),
    node("div", { className: "sc-grid" }, rows.map((r, i) => scoreCard(r, ranks[i]))),
  ]);
}