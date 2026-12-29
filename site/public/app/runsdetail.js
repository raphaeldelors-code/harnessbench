// runsdetail.js — harness run detail: seven questions, per-instance evidence, and
// the wall-chart host. Model-lane branches live in runmodels.js.

import {
  node,
  card,
  kv,
  table,
  fmtResolved,
  fmtWall,
  fmtTokens,
  fmtNum,
  fmtPct,
  wilson,
  smallSampleCI,
  outcomeEmoji,
  fmtInt,
  VERDICTS,
  verdictEmoji,
  tokenTotal,
  systemLabel,
  datasetLabel,
  NOT_RECORDED,
} from "./ui.js";
import { barChart } from "./charts.js";

const GH = "https://github.com/raphaeldelors-code/harnessbench/blob/main/runs/";
const legsOf = (run) => (run.legs && run.legs.length ? run.legs : Object.keys(run.harnesses || {}));
const wallMap = (run, leg) => {
  const m = new Map();
  for (const w of (run.windows || {})[leg] || []) m.set(w.inst, w.wall_s);
  return m;
};
const baseName = (u) => u.slice(u.lastIndexOf("/") + 1);

function notFound(mount, id) {
  mount.append(
    card(
      "⚠️ No such run",
      null,
      node("div", {}, [
        node("p", {
          text: `There is no run with id “${id}” in site.json. It may have been renamed, or the link is stale.`,
        }),
        node("p", {}, [node("a", { className: "target-link", href: "#/runs", text: "Back to runs" })]),
      ]),
    ),
  );
}

// — headline numbers: emoji + big number + label, the run's four story metrics —
function statBand(run, leg) {
  const stats = (run.harnesses || {})[leg] || {};
  const x = stats.resolved;
  const n = run.n_instances;
  const wall = stats.wall_s;
  const item = (emoji, num, lab, title) =>
    node("div", { className: "rstat", title }, [
      node("span", { className: "rstat__em", text: emoji, "aria-hidden": "true" }),
      node("span", { className: "rstat__num", text: num }),
      node("span", { className: "rstat__lab", text: lab }),
    ]);
  return node(
    "section",
    { className: "rband", "aria-label": leg ? `Headline numbers — ${leg}` : "Headline numbers" },
    [
      item(
        outcomeEmoji(x, n, {
          unresolved: stats.unresolved,
          empty: stats.empty,
          partial: stats.partial,
        }),
        fmtResolved(x, n),
        "resolved",
        `resolved — ${fmtResolved(x, n)}`,
      ),
      item("⏱️", fmtWall(wall), "wall", `wall time — ${fmtWall(wall)}`),
      item(
        "⚡",
        fmtNum(stats.resolved_per_gpu_h),
        "resolved/GPU-h",
        `resolved/GPU-h — ${fmtNum(stats.resolved_per_gpu_h)}`,
      ),
      item(
        "🧮",
        fmtTokens(tokenTotal(stats)),
        "tokens",
        `tokens — input ${fmtInt(stats.input_tokens)}, output ${fmtInt(stats.output_tokens)}, cache ${fmtInt(stats.cache_tokens)}`,
      ),
    ],
  );
}

/** The seven questions every published run answers, from what site.json carries. */
function questionsCard(run, leg, legs) {
  const dims = run.dimensions || {};
  const v = run.versions || {};
  const stats = (run.harnesses || {})[leg] || {};
  const x = stats.resolved;
  const n = run.n_instances;
  const ev = [`${GH}${run.id}/run.json`, `${GH}${run.id}/data/results.json`];
  if (Object.keys(v).length) ev.push(`${GH}${run.id}/data/versions.json`);
  if (((run.windows || {})[leg] || []).length) ev.push(`${GH}${run.id}/data/windows_${leg}.jsonl`);
  const caveats = [];
  if (run.standard !== "v2")
    caveats.push(
      "Legacy run: the manifest predates the v2 standard, so its rewards are historical and are not comparable to v2 rows.",
    );
  for (const c of run.caveats || []) caveats.push(String(c));
  // computed for this leg from the per-instance verdicts (R/P/U/E) + sample size
  const per = stats.per_instance || {};
  const ids = run.instances && run.instances.length ? run.instances : Object.keys(per);
  const u = ids.filter((i) => per[i] === "U");
  if (u.length)
    caveats.push(`${u.length} unresolved (${u.join(", ")}) — official tests failed on the produced patch.`);
  const e = ids.filter((i) => per[i] === "E");
  if (e.length) caveats.push(`${e.length} produced no patch (${e.join(", ")}).`);
  const p = ids.filter((i) => per[i] === "P");
  if (p.length) caveats.push(`${p.length} partial (${p.join(", ")}).`);
  if (n != null && n <= 40)
    caveats.push(`n=${n} is a small sample — indicative, not leaderboard-grade; the instance card shows the 95% CI.`);
  const setup = [
    v.engine ? `engine ${v.engine}` : null,
    v.gpu ? `GPU ${v.gpu}` : null,
    v.runner_workers != null ? `${v.runner_workers} runner workers` : null,
    v.per_instance_timeout_s != null ? `${v.per_instance_timeout_s}s per-instance timeout` : null,
  ]
    .filter(Boolean)
    .join("; ");
  const hv = v.harness_versions || {};
  // collapsed by default: the summary keeps the phrase (and a caveat-count teaser, so
  // the limits stay visible without opening anything — DESIGN_RULES #22)
  return node("details", { className: "card qseven" }, [
    node("summary", {}, [
      node("span", { text: "📋", "aria-hidden": "true" }),
      node("span", { text: "This run, in seven questions" }),
      run.date ? node("span", { className: "qdate", text: run.date }) : null,
      caveats.length ? node("span", { className: "qcount", text: `${caveats.length} caveats inside` }) : null,
    ]),
    kv([
      [
        "What ran?",
        `${systemLabel(run, leg)} on ${datasetLabel(run)} (instance set ${dims.instance_set || NOT_RECORDED}), rig ${
          dims.rig || run.rig_id || run.hardware || NOT_RECORDED
        }.`,
      ],
      [
        "Why does it matter?",
        run.notes ||
          (run.varied && run.varied.length
            ? `Varied dimension: ${run.varied.join(", ")}${run.baseline ? `; baseline ${run.baseline}` : ""}.`
            : "No provenance notes recorded for this run."),
      ],
      [
        "What is the metric?",
        `resolved = the official grader passed every test for the instance; here ${fmtResolved(x, n)} for leg "${leg}". wall_s is harness wall time (${fmtWall(stats.wall_s)}); resolved/GPU-h is ${fmtNum(stats.resolved_per_gpu_h)}.`,
      ],
      [
        "What setup?",
        (setup || "No version manifest recorded for this run.") + (hv[leg] ? ` · harness ${leg} ${hv[leg]}` : ""),
      ],
      ["Caveats?", caveats.length ? caveats.join(" ") : "None recorded — v2 manifest, no caveats."],
      [
        "Which version?",
        `standard ${run.standard || NOT_RECORDED}; dataset ${datasetLabel(run)}; instance set ${
          dims.instance_set || NOT_RECORDED
        }; legs ${legs.length ? legs.join(", ") : NOT_RECORDED}.`,
      ],
      [
        "Evidence?",
        node(
          "ul",
          {},
          ev.map((u) => node("li", {}, [node("a", { className: "target-link", href: u }, [baseName(u)])])),
        ),
      ],
    ]),
  ]);
}

/** Per-instance verdicts + wall times, slowest first; honest about missing windows. */
function instancesCard(run, leg) {
  const stats = (run.harnesses || {})[leg] || {};
  const per = stats.per_instance || {};
  const walls = wallMap(run, leg);
  const x = stats.resolved;
  const n = run.n_instances;
  const smallCI = smallSampleCI(x, n);
  const ci = x != null && n != null && n ? wilson(x, n) : null;
  const interval = smallCI || (ci ? `95% CI ${fmtPct(ci[0])}–${fmtPct(ci[1])}` : null);
  const ids = run.instances && run.instances.length ? run.instances : Object.keys(per);
  const cap = run.versions?.per_instance_timeout_s;
  const scale = Math.max(cap || 0, ...[...walls.values()].filter((w) => w != null), 1);
  // verdict cell: emoji + the same full label the scorecard strip builds (task, verdict,
  // cap hit, wall seconds) — an emoji never stands alone for a status (DESIGN_RULES)
  const verdictCell = (inst) => {
    const code = per[inst];
    const v = VERDICTS[code] || { label: code || "no verdict", cls: "", emoji: "?" };
    const wall = walls.has(inst) ? walls.get(inst) : null;
    let label = `${inst} — ${v.label}`;
    if (cap != null && wall != null && wall >= cap) label += `, hit the ${cap} s cap`;
    if (wall != null) label += `, ${fmtInt(wall)} s`;
    return verdictEmoji(code, label);
  };
  // wall cell: flat bar scaled to max(cap, slowest), seconds printed beside it (never
  // read off a pixel); cap-hit bars keep the timeout purple (DESIGN_RULES #20)
  const wallCell = (inst) => {
    const wall = walls.has(inst) ? walls.get(inst) : null;
    if (wall == null) return NOT_RECORDED;
    const isCap = cap != null && wall >= cap;
    let title = `${inst} — ${fmtInt(wall)} s`;
    if (isCap) title += `, hit the ${cap} s cap`;
    return node("span", { className: isCap ? "wcell cap" : "wcell", title }, [
      node("span", { className: "wbar", "aria-hidden": "true" }, [
        node("i", { style: `width: ${Math.max(2, Math.round((wall / scale) * 100))}%` }),
      ]),
      node("span", { className: "wsec", text: `${fmtInt(wall)} s` }),
    ]);
  };
  const rows = ids.map((inst) => [inst, verdictCell(inst), wallCell(inst)]);
  rows.sort((a, b) => {
    const wa = walls.get(a[0]);
    const wb = walls.get(b[0]);
    if (wa == null && wb == null) return String(a[0]).localeCompare(String(b[0]));
    if (wa == null) return 1;
    if (wb == null) return -1;
    return wb - wa;
  });
  const hasInstanceWalls = [...walls.entries()].some(
    ([inst, wall]) => inst !== "ALL" && wall != null,
  );
  return card(`Per-instance results — ${leg}`, `${ids.length} instances, slowest wall first`, node("div", {}, [
    node("p", {}, [
      node("strong", { text: fmtResolved(x, n) }),
      interval ? ` · ${interval}` : "",
      `; wall ${fmtWall(stats.wall_s)}; tokens ${fmtTokens(tokenTotal(stats))}; resolved/GPU-h ${fmtNum(stats.resolved_per_gpu_h)}`,
    ]),
    !hasInstanceWalls
      ? node("p", {
          className: "muted",
          text: "Per-instance wall times were not recorded; per-instance verdicts and totals remain visible.",
        })
      : null,
    ids.length ? table(["Instance", "Verdict", "Wall"], rows) : node("p", { text: NOT_RECORDED }),
  ]));
}

/** Wall-time bars (top 15), longest first; direct labels, no chartjunk. */
function chartCard(mount, run, leg) {
  const known = [...wallMap(run, leg).entries()]
    .filter(([inst]) => inst !== "ALL")
    .sort((a, b) => b[1] - a[1]);
  if (!known.some(([, wall]) => typeof wall === "number" && Number.isFinite(wall))) return;
  const top = known.slice(0, 15);
  const host = node("div", {});
  const el = card(
    `Wall time — ${leg}`,
    top.length < known.length ? `top ${top.length} of ${known.length} instances, longest first` : "one bar per instance, longest first",
    host,
  );
  // Attach first: fit() must measure the laid-out host, not its detached fallback.
  mount.append(el);
  barChart(host, {
    ariaLabel: `Wall time per instance for ${leg}, longest first`,
    rows: top.map(([inst, wall_s]) => ({ label: inst, value: wall_s })),
    format: fmtWall,
  });
}

export function renderHarnessDetail(mount, site, id, params) {
  const run = (site.runs || []).find((r) => r.id === id);
  if (!run) return notFound(mount, id);
  const legs = legsOf(run);
  const leg = legs.includes(params.leg) ? params.leg : legs[0] || "";
  mount.append(
    node("p", {}, [node("a", { className: "target-link", href: "#/runs", text: "Back to runs" })]),
    node("header", { className: "view-head" }, [
      node("h1", { text: run.id }),
      node("p", { className: "view-sub", text: run.date || NOT_RECORDED }),
      node("p", { className: "view-sub", text: systemLabel(run, leg) }),
      node("p", { className: "view-sub", text: datasetLabel(run) }),
    ]),
  );
  if (legs.length > 1)
    mount.append(
      node(
        "nav",
        { className: "legs", "aria-label": "Legs of this run" },
        legs.map((l) =>
          node("a", {
            href: `#/runs/${encodeURIComponent(id)}?leg=${encodeURIComponent(l)}`,
            "aria-current": l === leg ? "page" : null,
            text: l,
          }),
        ),
      ),
    );
  mount.append(statBand(run, leg), questionsCard(run, leg, legs), instancesCard(run, leg));
  chartCard(mount, run, leg);
  // fine-print: what the versions manifest already knows, in one muted line
  const v = run.versions || {};
  const hv = v.harness_versions || {};
  const parts = [
    v.recorded_utc,
    v.model_args ? `serving ${v.model_args}` : null,
    v.engine ? `engine ${v.engine}` : null,
    v.hardware?.os,
    v.hardware?.cpu,
    v.runner_workers != null ? `${v.runner_workers} workers` : null,
    v.per_instance_timeout_s != null ? `${v.per_instance_timeout_s}s per-instance cap` : null,
    hv[leg] ? `harness ${leg} ${hv[leg]}` : null,
  ].filter(Boolean);
  if (parts.length) mount.append(node("p", { className: "muted fineprint", text: parts.join("; ") }));
}
