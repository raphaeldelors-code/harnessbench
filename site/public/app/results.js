// results.js — #/results, the landing: the hero verdict banner, one scorecard per
// system, the wall-time-per-task chart, the task heatmap, the caveat chips, the
// numbers table (one row per run × leg system, competition-ranked on resolved %)
// and a compare panel that says per pair whether two systems are comparable.
// No coverage matrix, no cohort pickers, no controlled-diff panels — deliberate
// omissions (SPEC step 2).

import {
  node,
  fmtInt,
  fmtResolved,
  fmtWall,
  fmtTokens,
  fmtNum,
  tokenTotal,
  competitionRanks,
  table,
  card,
  chip,
  VERDICTS,
  noRuns,
  flags,
  systemLabel,
  datasetLabel,
} from "./ui.js";
import { list, setParam, toggleParam } from "./state.js";
import { wallChart } from "./charts.js";
import { heroBanner } from "./hero.js";
import { scorecards } from "./scorecards.js";

// — row model —
// One row per (run × leg): a row must be a complete system (DESIGN_RULES #5), and a
// multi-leg run has no honest single resolved%. Single-leg runs render exactly one
// row, i.e. one row per run. Multi-leg rows deep-link to #/runs/<id>?leg=<leg>.
function rowsOf(site) {
  const rows = [];
  for (const run of site.runs || []) {
    const legs = run.legs && run.legs.length ? run.legs : Object.keys(run.harnesses || {});
    const use = legs.length ? legs : [""];
    for (const leg of use) {
      rows.push({
        run,
        leg,
        stats: (run.harnesses || {})[leg] || {},
        multi: use.length > 1,
        key: use.length > 1 ? `${run.id}:${leg}` : run.id,
      });
    }
  }
  for (const r of rows) {
    r.x = r.stats.resolved || 0;
    r.n = r.run.n_instances || 0;
    r.pct = r.n ? r.x / r.n : 0;
  }
  rows.sort(
    (a, b) => b.pct - a.pct || String(b.run.date || "").localeCompare(String(a.run.date || "")),
  );
  return rows;
}

const runHref = (r) =>
  `#/runs/${encodeURIComponent(r.run.id)}${r.multi && r.leg ? `?leg=${encodeURIComponent(r.leg)}` : ""}`;

// — comparability: one-sentence verdict per pair, from the dimensions block —
const CMP_DIMS = [
  ["instance set", (r) => r.run.dimensions?.instance_set],
  ["dataset", (r) => r.run.dimensions?.dataset || r.run.dataset?.name],
  ["rig", (r) => r.run.dimensions?.rig || r.run.rig_id],
  ["config fingerprint", (r) => r.run.dimensions?.config_fingerprint],
];
function listPhrase(items) {
  if (items.length <= 1) return items[0] || "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
function verdict(a, b) {
  const diff = CMP_DIMS.filter(([, get]) => String(get(a) ?? "unknown") !== String(get(b) ?? "unknown")).map(
    ([name]) => name,
  );
  if (!diff.length) return "comparable — same instance set, dataset, rig and config fingerprint.";
  return `not comparable — different ${listPhrase(diff)}.`;
}

// — compare panel: side-by-side metrics + per-pair verdicts —
function comparePanel(rows, rankOf, selected) {
  const sel = selected.map((k) => rows.find((r) => r.key === k)).filter(Boolean);
  if (!sel.length) return null;
  const metric = (label, get) => [label, ...sel.map(get)];
  // ×-vs-best anchor: each system's efficiency against the best one on the site
  const bestEff = Math.max(0, ...rows.map((r) => r.stats.resolved_per_gpu_h || 0));
  const metrics = [
    metric("Rank", (r) => String(rankOf.get(r.key))),
    metric("Resolved", (r) => fmtResolved(r.x, r.n)),
    metric("resolved/GPU-h", (r) => fmtNum(r.stats.resolved_per_gpu_h)),
    metric("× vs best (resolved/GPU-h)", (r) =>
      bestEff > 0 && (r.stats.resolved_per_gpu_h || 0) > 0
        ? `${((r.stats.resolved_per_gpu_h || 0) / bestEff).toFixed(1)}×`
        : "–"),
    metric("Wall time", (r) => fmtWall(r.stats.wall_s)),
    metric("Tokens (in+out+cache)", (r) => fmtTokens(tokenTotal(r.stats))),
    metric("Standard", (r) => r.run.standard || "?"),
    metric("Dataset", (r) => datasetLabel(r.run)),
    metric("Instance set", (r) => String(r.run.dimensions?.instance_set || "?").slice(0, 12)),
    metric("Rig", (r) => r.run.dimensions?.rig || r.run.rig_id || "?"),
    metric("Date", (r) => r.run.date || "?"),
  ];
  const verdicts = node("ul", { className: "verdicts" });
  for (let i = 0; i < sel.length; i++)
    for (let j = i + 1; j < sel.length; j++)
      verdicts.append(
        node("li", {}, [
          node("strong", { text: `${systemLabel(sel[i].run, sel[i].leg)} vs ${systemLabel(sel[j].run, sel[j].leg)}: ` }),
          verdict(sel[i], sel[j]),
        ]),
      );
  const clear = node("button", { className: "btn", type: "button", text: "Clear selection" });
  clear.addEventListener("click", () => setParam("cmp", ""));
  return card(
    `Compare (${sel.length})`,
    "a column is a system; the verdicts say what may be compared",
    node("div", {}, [
      table(["", ...sel.map((r) => systemLabel(r.run, r.leg))], metrics),
      verdicts.childNodes.length ? verdicts : null,
      node("p", {}, [clear]),
    ]),
  );
}

/** Wall time of one instance of one row's leg, from the run's windows; null when absent. */
const wallOf = (r, inst) => {
  for (const w of (r.run.windows || {})[r.leg] || []) if (w.inst === inst) return w.wall_s;
  return null;
};

// — wall-time chart: one bar per task × system, the cap marked, capnote beneath —
function wallChartCard(rows) {
  const timed = rows.filter((r) => ((r.run.windows || {})[r.leg] || []).length);
  if (!timed.length)
    return card(
      "Wall time per task",
      "no per-task wall times recorded",
      node("p", {
        className: "muted",
        text: "These systems carry no per-task window data, so there is nothing honest to chart.",
      }),
    );
  // tasks: the union of recorded per-instance windows (never the "ALL" aggregate),
  // first-seen order; a system missing a task gets a gap, not a fabricated bar
  const tasks = [];
  for (const r of timed)
    for (const w of (r.run.windows || {})[r.leg] || [])
      if (w.inst !== "ALL" && w.wall_s != null && !tasks.includes(w.inst)) tasks.push(w.inst);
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
  const host = node("div", {});
  const el = card(
    "Wall time per task",
    `${tasks.length} tasks × ${timed.length} systems, one bar per task`,
    host,
  );
  wallChart(host, { ariaLabel, tasks, series, cap });
  // a timeout is not a proven failure: say so whenever any bar reached the cap
  if (cap != null && hits > 0)
    host.append(
      node("p", { className: "capnote" }, [
        node("span", { text: "⚠️", "aria-hidden": "true" }),
        ` ${hits} of ${bars} task bars hit the ${fmtInt(cap)} s cap — a timeout is not a proven failure.`,
      ]),
    );
  return el;
}

// — task heatmap: systems × tasks; every cell is the verdict emoji + wall seconds —
function heatCell(r, inst) {
  const code = (r.stats.per_instance || {})[inst];
  const v = VERDICTS[code];
  const wall = wallOf(r, inst);
  const cap = r.run.versions?.per_instance_timeout_s;
  if (!v && wall == null)
    return node("td", { title: `${inst} — nothing recorded` }, [
      node("span", { className: "heat__s", text: "–" }),
    ]);
  const isCap = v && cap != null && wall != null && wall >= cap;
  let aria = `${inst} — ${v ? v.label : "no verdict"}`;
  if (isCap) aria += ", hit the cap";
  let title = aria;
  if (isCap) title += `, hit the ${fmtInt(cap)} s cap`;
  if (wall != null) title += `, ${fmtInt(wall)} s`;
  return node("td", { className: v ? v.cls : null, title }, [
    node("span", {
      className: "heat__em",
      role: "img",
      "aria-label": v ? v.label : "no verdict",
      text: v ? v.emoji || "?" : "?",
    }),
    node("span", { className: "heat__s", text: wall != null ? `${fmtInt(wall)} s` : "–" }),
  ]);
}

function heatCard(rows) {
  // tasks: the union of every row's declared instances (or verdict keys), first-seen order
  const tasks = [];
  for (const r of rows)
    for (const t of r.run.instances || Object.keys(r.stats.per_instance || {}))
      if (!tasks.includes(t)) tasks.push(t);
  if (!rows.length || !tasks.length) return null;
  // .heat, not .tbl: phones keep the matrix and scroll it inside .table-wrap instead of
  // stacking it (a stacked matrix loses the column comparison it exists for)
  return card("Task heatmap", "verdict emoji and wall seconds for every task", node("div", { className: "table-wrap" }, [
    node("table", { className: "heat" }, [
      node("thead", {}, [
        node("tr", {}, [
          node("th", { text: "System", scope: "col" }),
          ...tasks.map((t) => node("th", { text: t.split("__").pop(), title: t, translate: "no", scope: "col" })),
        ]),
      ]),
      node("tbody", {}, rows.map((r) =>
        node("tr", {}, [
          node("th", { scope: "row", translate: "no", title: r.run.id, text: systemLabel(r.run, r.leg) }),
          ...tasks.map((t) => heatCell(r, t)),
        ]),
      )),
    ]),
  ]));
}

// — caveat chips: the standing limits of the page, computed from the data —
function caveatChips(site, rows) {
  const chips = [];
  const ns = [...new Set(rows.map((r) => r.n).filter((v) => v > 0))];
  if (ns.length === 1 && ns[0] <= 40)
    chips.push(
      chip(
        "📏",
        `n=${ns[0]}`,
        `small sample — a ${ns[0]}-task run is indicative, not leaderboard-grade; the Wilson 95% CI in the run detail shows the spread`,
      ),
    );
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
      chips.push(
        chip(
          "⏱️",
          `${hits} of ${bars} hit the ${fmtInt(caps[0])} s cap`,
          "a timeout is not a proven failure — the task may have been solved with more time",
        ),
      );
  }
  const rigs = [...new Set((site.runs || []).map((r) => r.dimensions?.rig || r.rig_id || r.hardware).filter(Boolean))];
  if (rigs.length === 1)
    chips.push(
      chip("🖥️", `single rig — ${rigs[0]}`, "every published run used one rig; hardware differences are not measured here"),
    );
  if ((site.runs || []).length === 1)
    chips.push(
      chip("🔁", "1 run, no repetition", "run-to-run variance is not measured; a second run of the same system would bound it"),
    );
  if (!chips.length) return null;
  return node("section", { className: "caveats", "aria-label": "Read with care" }, [
    node("div", { className: "sect-head" }, [
      node("h2", { text: "Read with care" }),
      node("span", { className: "sect-note", text: "what these numbers cannot tell you yet" }),
    ]),
    node("div", { className: "cavrow" }, chips),
  ]);
}

/** Fine print: one provenance line per run (id, recording time, engine, cap, harness
 *  versions) under everything on the page — the manifest facts, in muted text. */
function finePrint(rows) {
  const byRun = new Map();
  for (const r of rows) {
    if (!byRun.has(r.run)) byRun.set(r.run, []);
    byRun.get(r.run).push(r.leg);
  }
  const lines = [];
  for (const [run, legs] of byRun) {
    const v = run.versions || {};
    const hv = v.harness_versions || {};
    const cap = v.per_instance_timeout_s;
    const parts = [
      run.id,
      v.recorded_utc ? `recorded ${v.recorded_utc}` : null,
      v.engine ? `engine ${v.engine}` : null,
      cap != null ? `${fmtInt(cap)} s cap` : null,
      ...legs.filter(Boolean).flatMap((l) => (hv[l] ? [`harness ${l} ${hv[l]}`] : [])),
    ].filter(Boolean);
    lines.push(node("p", { className: "muted fineprint", text: parts.join(" · ") }));
  }
  return lines;
}

export function renderResults(mount, { site, params }) {
  mount.append(
    node("header", { className: "view-head" }, [
      node("h1", { text: "Results" }),
      node("p", {
        className: "view-sub",
        text: "Every system we have measured — a harness × a model × a dataset — ranked by tasks solved.",
      }),
    ]),
  );
  // #statband now hosts the hero banner; the class is dropped because .statband is an
  // auto-fit 150px grid that would squeeze it (smoke only checks the id)
  const band = node("div", { id: "statband" });
  const lb = node("div", { id: "leaderboard", className: "leaderboard" });
  mount.append(band);
  const runs = site.runs || [];
  const rows = rowsOf(site);
  if (!runs.length || !rows.length) {
    band.append(noRuns());
    lb.append(
      noRuns(
        "No runs yet — the leaderboard (rank, system, dataset, resolved x/N = p%, efficiency, tokens, date) appears after the first bench.",
      ),
    );
    mount.append(lb);
    return;
  }
  // leaderboard: one row per system, competition ranks (1,2,3,3,5) on resolved %
  const ranks = competitionRanks(rows, (r) => r.pct);
  const rankOf = new Map(rows.map((r, i) => [r.key, ranks[i]]));
  band.append(heroBanner(rows, ranks));
  // DOM order on a populated site: statband (hero) → scorecards → wall chart → heatmap
  // → caveat chips → leaderboard → compare panel → fine print
  mount.append(scorecards(rows, ranks), wallChartCard(rows));
  const heat = heatCard(rows);
  if (heat) mount.append(heat);
  const caveats = caveatChips(site, rows);
  if (caveats) mount.append(caveats);
  mount.append(lb);
  const selected = list(params, "cmp");
  const head = ["", "System", "Dataset", "Resolved", "resolved/GPU-h", "Tokens", "Date", "Flags"];
  const body = rows.map((r) => {
    const cb = node("input", { type: "checkbox", "aria-label": `compare ${systemLabel(r.run, r.leg)}` });
    cb.checked = selected.includes(r.key);
    cb.addEventListener("change", () => toggleParam("cmp", r.key));
    const fl = flags(r.run, site.generated);
    return [
      node("label", { className: "chk" }, [cb]),
      node("a", { href: runHref(r), text: systemLabel(r.run, r.leg), title: r.run.id }),
      node("span", { className: "badge", text: datasetLabel(r.run), title: r.run.dataset?.source || "dataset" }),
      fmtResolved(r.x, r.n),
      fmtNum(r.stats.resolved_per_gpu_h),
      node("span", {
        text: fmtTokens(tokenTotal(r.stats)),
        title: `input ${fmtInt(r.stats.input_tokens)} · output ${fmtInt(r.stats.output_tokens)} · cache ${fmtInt(r.stats.cache_tokens)}`,
      }),
      r.run.date || "–",
      fl.length ? node("span", { className: "badge-row" }, fl) : "–",
    ];
  });
  lb.append(
    node("div", { className: "sect-head" }, [
      node("h2", { text: "The numbers" }),
      node("span", { className: "sect-note", text: "one row per system, ranked by resolved %" }),
    ]),
    table(head, body),
  );
  if (!selected.length)
    lb.append(
      node("p", {
        className: "muted",
        text: "Tick rows to compare two systems side by side — the panel also says whether they are comparable.",
      }),
    );

  const panel = comparePanel(rows, rankOf, selected);
  if (panel) mount.append(panel);

  for (const line of finePrint(rows)) mount.append(line);
}
