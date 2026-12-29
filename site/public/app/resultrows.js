// resultrows.js — harness-only row models and static evidence ledgers for Results.
// This module reads site.runs only; model-lane records belong to the Runs archive.

import {
  node,
  card,
  table,
  fmtInt,
  fmtResolved,
  smallSampleCI,
  fmtWall,
  fmtNum,
  fmtTokens,
  tokenTotal,
  systemLabel,
  datasetLabel,
  VERDICTS,
} from "./ui.js";

/** One row per published harness run × leg, with no model-lane rows. */
export function rowsOf(site) {
  const rows = [];
  for (const run of site.runs || []) {
    const legs = run.legs && run.legs.length ? run.legs : Object.keys(run.harnesses || {});
    const use = legs.length ? legs : [""];
    for (const leg of use) {
      const stats = (run.harnesses || {})[leg] || {};
      const x = stats.resolved ?? null;
      const n = run.n_instances ?? null;
      rows.push({
        run,
        leg,
        stats,
        multi: use.length > 1,
        key: use.length > 1 ? `${run.id}:${leg}` : run.id,
        x,
        n,
        pct: x != null && n ? x / n : null,
      });
    }
  }
  return rows.sort(
    (a, b) =>
      String(b.run.date || "").localeCompare(String(a.run.date || "")) ||
      systemLabel(a.run, a.leg).localeCompare(systemLabel(b.run, b.leg)),
  );
}

export const runHref = (r) =>
  `#/runs/${encodeURIComponent(r.run.id)}${r.multi && r.leg ? `?leg=${encodeURIComponent(r.leg)}` : ""}`;

const wallOf = (r, inst) => {
  for (const w of (r.run.windows || {})[r.leg] || []) if (w.inst === inst) return w.wall_s;
  return null;
};

const DIMENSIONS = [
  ["model", (r) => r.run.model || r.run.dimensions?.model],
  ["config fingerprint", (r) => r.run.dimensions?.config_fingerprint],
  ["dataset", (r) => datasetLabel(r.run)],
  ["instance set", (r) => r.run.dimensions?.instance_set],
  ["rig", (r) => r.run.dimensions?.rig || r.run.rig_id || r.run.hardware],
];

/** A static, data-derived comparability statement; never a picker or a diff panel. */
export function comparabilityNote(rows) {
  if (rows.length < 2) return "Comparability note: only one harness row is published; no comparison is implied.";
  const held = DIMENSIONS.filter(([, get]) => {
    const values = rows.map((r) => String(get(r) ?? ""));
    return values.every(Boolean) && new Set(values).size === 1;
  }).map(([name]) => name);
  const varied = DIMENSIONS.filter(([, get]) => new Set(rows.map((r) => String(get(r) ?? "unknown"))).size > 1).map(
    ([name]) => name,
  );
  const shared = held.length ? `share ${held.join(", ")}` : "do not share a recorded dimension set";
  const difference = varied.length ? `; ${varied.join(", ")} vary` : "";
  return `Comparability note: these harness rows ${shared}${difference}. This is a static note, not a controlled comparison.`;
}

/** A stacked-friendly evidence table, not a task matrix with hidden columns. */
export function evidenceCard(rows) {
  const body = [];
  let tasks = 0;
  for (const r of rows) {
    const ids = r.run.instances && r.run.instances.length ? r.run.instances : Object.keys(r.stats.per_instance || {});
    tasks += ids.length;
    for (const inst of ids) {
      const code = (r.stats.per_instance || {})[inst];
      const verdict = VERDICTS[code];
      const wall = wallOf(r, inst);
      const cap = r.run.versions?.per_instance_timeout_s;
      let status = verdict ? `${verdict.emoji} ${verdict.label}` : "Not recorded";
      if (verdict && cap != null && wall != null && wall >= cap) status += `; hit the ${fmtInt(cap)} s cap`;
      body.push([
        node("a", { className: "target-link", href: runHref(r), text: systemLabel(r.run, r.leg), title: r.run.id }),
        inst,
        status,
        wall != null ? `${fmtInt(wall)} s` : null,
      ]);
    }
  }
  if (!body.length) return null;
  return card("Per-instance evidence", `${tasks} system/task records; no sideways matrix`, table(
    ["System", "Task", "Verdict", "Wall"],
    body,
  ));
}

/** The complete harness numbers ledger, with exact values in the DOM. */
export function numbersTable(rows) {
  const head = ["System", "Dataset", "Resolved", "Wall", "resolved/GPU-h", "Tokens", "Date"];
  const body = rows.map((r) => {
    const interval = smallSampleCI(r.x, r.n);
    const resolved = `${fmtResolved(r.x, r.n)}${interval ? ` · ${interval}` : ""}`;
    return [
      node("a", { className: "target-link", href: runHref(r), text: systemLabel(r.run, r.leg), title: r.run.id }),
      datasetLabel(r.run),
      resolved,
      fmtWall(r.stats.wall_s),
      fmtNum(r.stats.resolved_per_gpu_h),
      fmtTokens(tokenTotal(r.stats)),
      r.run.date || null,
    ];
  });
  const values = table(head, body);
  [...values.querySelectorAll("tbody tr")].forEach((tr, i) => {
    tr.dataset.runId = rows[i].run.id;
    tr.dataset.leg = rows[i].leg;
  });
  return node("div", {}, [
    node("div", { className: "sect-head" }, [
      node("h2", { text: "Harness task results" }),
      node("span", { className: "sect-note", text: "one row per published run and harness leg" }),
    ]),
    node("p", { className: "comparability-note", text: comparabilityNote(rows) }),
    values,
  ]);
}

/** Plain provenance lines; missing manifest fields are not silently discarded. */
export function finePrint(rows) {
  const byRun = new Map();
  for (const r of rows) {
    if (!byRun.has(r.run)) byRun.set(r.run, []);
    byRun.get(r.run).push(r.leg);
  }
  const lines = [];
  for (const [run, legs] of byRun) {
    const v = run.versions || {};
    const hv = v.harness_versions || {};
    const parts = [
      run.id,
      v.recorded_utc ? `recorded ${v.recorded_utc}` : null,
      v.engine ? `engine ${v.engine}` : null,
      v.per_instance_timeout_s != null ? `${fmtInt(v.per_instance_timeout_s)} s cap` : null,
      ...legs.filter(Boolean).flatMap((l) => (hv[l] ? [`harness ${l} ${hv[l]}`] : [])),
    ].filter(Boolean);
    lines.push(node("p", { className: "muted fineprint", text: parts.join("; ") }));
  }
  return lines;
}
