// results.js — #/results: harness-lane evidence only. The complete model archive is
// deliberately rendered by Runs, never mixed into this ledger or its charts.

import { node, card, chip, noRuns, fmtInt, systemLabel } from "./ui.js";
import { wallChart } from "./charts.js";
import { heroBanner } from "./hero.js";
import { scorecards } from "./scorecards.js";
import { rowsOf, evidenceCard, numbersTable, finePrint, comparabilityGroups, comparabilityNote } from "./resultrows.js";

const wallOf = (r, inst) => {
  for (const w of (r.run.windows || {})[r.leg] || []) if (w.inst === inst) return w.wall_s;
  return null;
};

/** Attach the chart host before drawing so its canvas uses the laid-out width. */
function wallChartGroup(mount, rows, allRows) {
  mount.append(node("p", { className: "comparability-note", text: comparabilityNote(rows, allRows) }));
  const timed = rows.filter((r) =>
    ((r.run.windows || {})[r.leg] || []).some((w) => w.inst !== "ALL" && w.wall_s != null),
  );
  if (!timed.length) {
    mount.append(
      card(
        "Wall time per task",
        "harness totals and per-instance verdicts remain visible",
        node("p", {
          className: "muted",
          text: "Per-instance wall times were not recorded.",
        }),
      ),
    );
    return;
  }
  const tasks = [];
  for (const r of timed)
    for (const w of (r.run.windows || {})[r.leg] || [])
      if (w.inst !== "ALL" && !tasks.includes(w.inst)) tasks.push(w.inst);
  const caps = [...new Set(timed.map((r) => r.run.versions?.per_instance_timeout_s).filter((c) => c != null))];
  const cap = caps.length === 1 ? caps[0] : null;
  const series = timed.map((r) => ({
    label: systemLabel(r.run, r.leg),
    values: tasks.map((t) => wallOf(r, t) ?? null),
  }));
  let hits = 0;
  let bars = 0;
  if (cap != null)
    for (const s of series)
      for (const v of s.values)
        if (v != null) {
          bars++;
          if (v >= cap) hits++;
        }
  const ariaLabel = `Wall time per task — ${series.map((s) => s.label).join(" and ")}, wall seconds per task${
    cap != null ? `, dashed line marks the ${fmtInt(cap)} s per-instance cap` : ""
  }`;
  const host = node("div", { className: "chart-host" });
  mount.append(card("Wall time per task", `${tasks.length} tasks × ${timed.length} systems`, host));
  wallChart(host, { ariaLabel, tasks, series, cap });
  if (cap != null && hits > 0)
    host.append(
      node("p", { className: "capnote" }, [
        node("span", { text: "⚠️", "aria-hidden": "true" }),
        ` ${hits} of ${bars} task bars hit the ${fmtInt(cap)} s cap — a timeout is not a proven failure.`,
      ]),
    );
}

/** Draw separate wall charts whenever their comparison dimensions differ. */
function wallChartCard(mount, rows) {
  const groups = comparabilityGroups(rows);
  if (groups.length === 1) {
    wallChartGroup(mount, rows, rows);
    return;
  }
  groups.forEach((group, index) => {
    const section = node("section", {
      className: "comparability-group",
      "data-group": String(index + 1),
    }, [node("h3", { text: `Comparable group ${index + 1}` })]);
    mount.append(section);
    wallChartGroup(section, group, rows);
  });
}

/** Standing limits are attached to the evidence, not hidden in a picker. */
function caveatChips(rows) {
  const chips = [];
  const ns = [...new Set(rows.map((r) => r.n).filter((v) => v > 0))];
  if (ns.length === 1 && ns[0] <= 40)
    chips.push(chip("📏", `n=${ns[0]}`, `small sample — indicative, not leaderboard-grade; open the run detail for the interval`));
  const caps = [...new Set(rows.map((r) => r.run.versions?.per_instance_timeout_s).filter((c) => c != null))];
  if (caps.length === 1) {
    let hits = 0;
    let bars = 0;
    for (const r of rows)
      for (const w of (r.run.windows || {})[r.leg] || [])
        if (w.inst !== "ALL" && w.wall_s != null) {
          bars++;
          if (w.wall_s >= caps[0]) hits++;
        }
    if (hits > 0)
      chips.push(chip("⏱️", `${hits} of ${bars} hit the ${fmtInt(caps[0])} s cap`, "a timeout is not a proven failure"));
  }
  const rigs = [...new Set(rows.map((r) => r.run.dimensions?.rig || r.run.rig_id || r.run.hardware).filter(Boolean))];
  if (rigs.length === 1) chips.push(chip("🖥️", `single rig — ${rigs[0]}`, "hardware differences are not measured here"));
  if (new Set(rows.map((r) => r.run)).size === 1) chips.push(chip("🔁", "1 run, no repetition", "run-to-run variance is not measured"));
  if (!chips.length) return null;
  return node("section", { className: "caveats", "aria-label": "Read with care" }, [
    node("div", { className: "sect-head" }, [
      node("h2", { text: "Read with care" }),
      node("span", { className: "sect-note", text: "limits attached to these harness measurements" }),
    ]),
    node("div", { className: "cavrow" }, chips),
  ]);
}

export function renderResults(mount, { site }) {
  mount.append(
    node("header", { className: "view-head" }, [
      node("h1", { text: "Results" }),
      node("p", {
        className: "view-sub",
        text: "Harness task results only. Every count keeps its denominator and its units.",
      }),
    ]),
  );
  const band = node("div", { id: "statband" });
  const ledger = node("div", { className: "results-ledger" });
  const lb = node("div", { id: "leaderboard", className: "leaderboard" });
  mount.append(band, ledger, lb);
  const rows = rowsOf(site);
  if (!rows.length) {
    band.append(noRuns("No harness task runs yet — Results will show harness evidence after the first bench."));
    lb.append(noRuns("No harness rows yet — open Method to learn how to publish one."));
    return;
  }
  band.append(heroBanner(rows));
  ledger.append(scorecards(rows));
  wallChartCard(ledger, rows);
  const evidence = evidenceCard(rows);
  if (evidence) ledger.append(evidence);
  const caveats = caveatChips(rows);
  if (caveats) ledger.append(caveats);
  lb.append(numbersTable(rows));
  for (const line of finePrint(rows)) ledger.append(line);
}
