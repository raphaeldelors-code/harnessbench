// hero.js — a plain latest-harness receipt. Metrics are complete phrases with
// denominators or units; this is not a cross-lane or cross-system ranking.

import {
  node,
  chip,
  fmtInt,
  fmtWall,
  fmtTokens,
  fmtNum,
  fmtResolved,
  smallSampleCI,
  outcomeEmoji,
  systemLabel,
  datasetLabel,
  tokenTotal,
  NOT_RECORDED,
} from "./ui.js";

const withUnit = (value, unit) => (value === NOT_RECORDED ? NOT_RECORDED : `${value} ${unit}`);

export function heroBanner(rows) {
  const latest = rows[0];
  const stats = latest.stats;
  const wall = stats.wall_s;
  const result = fmtResolved(latest.x, latest.n);
  const resolvedText = result === NOT_RECORDED ? result : `${result} resolved`;
  const interval = smallSampleCI(latest.x, latest.n);
  const efficiency = stats.resolved_per_gpu_h;
  const tokens = tokenTotal(stats);
  const efficiencyTitle = latest.x == null || wall == null || efficiency == null
    ? "resolved/GPU-h — Not recorded"
    : `${fmtInt(latest.x)} resolved ÷ ${(wall / 3600).toFixed(2)} GPU-h`;
  const tokenTitle = tokens == null
    ? "tokens — Not recorded"
    : `tokens — input ${fmtInt(stats.input_tokens)}, output ${fmtInt(stats.output_tokens)}, cache ${fmtInt(stats.cache_tokens)}`;
  const status = outcomeEmoji(latest.x, latest.n, {
    unresolved: stats.unresolved,
    empty: stats.empty,
    partial: stats.partial,
  });
  return node("section", { className: "hero", "aria-label": "Latest published harness row" }, [
    node("div", { className: "hero__body" }, [
      node("p", { className: "hero__kicker", text: `Harness result · ${datasetLabel(latest.run)} · ${latest.run.date || NOT_RECORDED}` }),
      node("p", { className: "hero__pct", text: `${status} ${resolvedText}${interval ? ` · ${interval}` : ""}` }),
      node("p", { className: "hero__sys", translate: "no", text: systemLabel(latest.run, latest.leg) }),
      node("div", { className: "hero__chips" }, [
        chip("⏱️", withUnit(fmtWall(wall), "wall"), wall == null ? "wall time — Not recorded" : `wall time — ${fmtInt(wall)} s`),
        chip("⚡", withUnit(fmtNum(efficiency), "resolved/GPU-h"), efficiencyTitle),
        chip("🧮", withUnit(fmtTokens(tokens), "tokens"), tokenTitle),
      ]),
      node("p", {
        className: "hero__lead",
        text: `Run ${latest.run.id}. Open the row for per-instance evidence and raw files; these are harness measurements, not a leaderboard.`,
      }),
    ]),
  ]);
}
