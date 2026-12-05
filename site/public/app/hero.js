// hero.js — the hero verdict banner for the Results view (docs/DESIGN_REVIEW.md §4):
// trophy, best system, big resolved %, chip row (tasks x/N, wall, resolved/GPU-h,
// tokens) and the ×-vs-#2 efficiency anchor. Every number is derived client-side from
// site.json fields only, exactly as the old takeaway line did (DESIGN_RULES:
// denominators on every ratio, comparability printed, not implied).

import { node, fmtInt, fmtWall, fmtTokens, fmtNum, systemLabel, datasetLabel, tokenTotal } from "./ui.js";

// Dimensions that make two systems comparable. A dimension counts as shared only when
// every row actually holds it — never "same unknown".
const HELD_DIMS = [
  ["model", (r) => r.run.model],
  ["rig", (r) => r.run.dimensions?.rig || r.run.rig_id],
  ["dataset", (r) => datasetLabel(r.run)],
  ["instance set", (r) => r.run.dimensions?.instance_set],
  ["config fingerprint", (r) => r.run.dimensions?.config_fingerprint],
];

function heldDims(rows) {
  return HELD_DIMS.filter(([, get]) => {
    const vals = new Set(rows.map((r) => String(get(r) ?? "unknown")));
    const v = vals.size === 1 ? [...vals][0] : null;
    return v != null && v !== "unknown" && v !== "?" && v !== "";
  }).map(([name]) => name);
}

/** "a, b and c" / "a and b" / "a" — the same phrase shape the compare verdicts use. */
function phrase(items) {
  if (items.length <= 1) return items[0] || "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** A hero chip: decorative emoji (aria-hidden) + text; the raw breakdown lives in the title. */
function chip(emoji, text, title) {
  return node("span", { className: "hchip", title: title || null }, [
    node("span", { text: emoji, "aria-hidden": "true" }),
    text,
  ]);
}

export function heroBanner(rows, ranks) {
  const best = rows[0]; // rows are sorted by resolved % desc, then date desc
  const stats = best.stats;
  const wall = stats.wall_s;
  const datasets = new Set(rows.map((r) => datasetLabel(r.run)));
  const kicker = datasets.size === 1 ? `Best system on ${[...datasets][0]}` : "Best system so far";

  const chips = node("div", { className: "hero__chips" }, [
    chip("✅", `${best.x}/${best.n} tasks`, `resolved — ${best.x} of ${best.n} tasks`),
    chip("⏱️", fmtWall(wall), `wall time — ${fmtInt(wall)} s`),
    chip(
      "⚡",
      `${fmtNum(stats.resolved_per_gpu_h)} /GPU-h`,
      `${best.x} resolved ÷ ${((wall || 0) / 3600).toFixed(2)} GPU-h`,
    ),
    chip(
      "🧮",
      fmtTokens(tokenTotal(stats)),
      `tokens — input ${fmtInt(stats.input_tokens)}, output ${fmtInt(stats.output_tokens)}, cache ${fmtInt(stats.cache_tokens)}`,
    ),
  ]);
  const held = heldDims(rows);
  if (held.length >= 2 && rows.length >= 2)
    chips.append(chip("🔗", `Same ${phrase(held)}`, `every system shares: ${held.join(", ")}`));

  // ×-vs-#2 anchor: same derivation as the old takeaway, tied out (#2 means strictly worse rank)
  let lead = null;
  const bestEff = stats.resolved_per_gpu_h || 0;
  const i = ranks.findIndex((rk) => rk > ranks[0]);
  if (i > -1) {
    const secondEff = rows[i].stats.resolved_per_gpu_h || 0;
    if (bestEff > 0 && secondEff > 0)
      lead = node("p", { className: "hero__lead" }, [
        "That is ",
        node("strong", { text: `${(bestEff / secondEff).toFixed(1)}×` }),
        ` the resolved/GPU-h of #${ranks[i]} (${systemLabel(rows[i].run, rows[i].leg)}).`,
      ]);
  }

  return node("section", { className: "hero", "aria-label": kicker }, [
    node("div", { className: "hero__trophy", text: "🏆", "aria-hidden": "true" }),
    node("div", { className: "hero__body" }, [
      node("p", { className: "hero__kicker", text: kicker }),
      node("p", { className: "hero__pct", text: `${Math.round(best.pct * 100)}%` }),
      node("p", { className: "hero__sys", translate: "no", text: systemLabel(best.run, best.leg) }),
      chips,
      lead,
    ]),
  ]);
}