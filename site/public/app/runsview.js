// runsview.js — #/runs (run cards: status emoji, the resolved headline, dataset/rig
// chips — newest first) and #/runs/<id> (the full story): a headline stat band, the
// seven questions collapsed into one disclosure, emoji verdicts with inline wall bars
// (slowest wall first), and the wall-time bar chart. Evidence links point at the run's
// files on main (decision 8); what site.json cannot know, we do not link.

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
  fmtInt,
  chip,
  VERDICTS,
  verdictEmoji,
  tokenTotal,
  noRuns,
  flags,
  systemLabel,
  datasetLabel,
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

// — #/runs list: one card per run, newest first —
function runCard(run, generated) {
  const legs = legsOf(run);
  const single = legs.length === 1;
  const stats = single ? (run.harnesses || {})[legs[0]] || {} : null;
  const fl = flags(run, generated);
  const x = (stats && stats.resolved) || 0;
  const n = run.n_instances || 0;
  // status emoji, never alone for a status: the headline number beside it and the
  // title/aria-label carry the full meaning (DESIGN_RULES)
  const emoji = !single ? "🔁" : n === 0 ? "📭" : x === n ? "🏆" : x > 0 ? "✅" : "❌";
  const status = !single
    ? `${legs.length} legs — per-leg results live in the run detail`
    : n === 0
      ? "no instances recorded"
      : `resolved — ${fmtResolved(x, n)}`;
  const rig = run.dimensions?.rig || run.rig_id || run.hardware;
  return card(run.id, run.date || null, node("div", { className: "rcard" }, [
    node("p", { className: "rcard__head" }, [
      node("span", { className: "rcard__em", text: emoji, role: "img", "aria-label": status, title: status }),
      node("span", { className: "rcard__num", text: single ? fmtResolved(x, n) : String(legs.length) }),
      node("span", { className: "rcard__lab", text: single ? "resolved" : "legs" }),
    ]),
    node("p", { className: "rcard__sys", text: systemLabel(run, single ? legs[0] : null) }),
    node("div", { className: "rcard__chips" }, [
      chip("📋", datasetLabel(run), "dataset — the instance source this run used"),
      rig ? chip("🖥", rig, "rig — the hardware every number on this card came from") : null,
      run.standard
        ? chip("📏", `standard ${run.standard}`, "manifest standard — v2 rows are comparable; pre-standard rows are historical")
        : null,
    ]),
    fl.length ? node("p", { className: "badge-row" }, fl) : null,
    node("a", { className: "btn", href: `#/runs/${encodeURIComponent(run.id)}` }, ["Open run detail"]),
  ]));
}

// — #/runs/<id> detail —
function notFound(mount, id) {
  mount.append(
    card(
      "⚠️ No such run",
      null,
      node("div", {}, [
        node("p", {
          text: `There is no run with id “${id}” in site.json. It may have been renamed, or the link is stale.`,
        }),
        node("p", {}, [node("a", { href: "#/runs", text: "Back to all runs" })]),
      ]),
    ),
  );
}

// — headline numbers: emoji + big number + label, the run's four story metrics —
function statBand(run, leg) {
  const stats = (run.harnesses || {})[leg] || {};
  const x = stats.resolved || 0;
  const n = run.n_instances || 0;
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
      item("✅", `${x}/${n}`, n ? `resolved — ${fmtPct(x / n)}` : "resolved", `resolved — ${fmtResolved(x, n)}`),
      item("⏱️", fmtWall(wall), "wall", `wall time — ${fmtInt(wall)} s`),
      item(
        "⚡",
        fmtNum(stats.resolved_per_gpu_h),
        "resolved/GPU-h",
        `${x} resolved ÷ ${((wall || 0) / 3600).toFixed(2)} GPU-h`,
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
  const x = stats.resolved || 0;
  const n = run.n_instances || 0;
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
  if (n <= 40)
    caveats.push(`n=${n} is a small sample — indicative, not leaderboard-grade; the instance card shows the 95% CI.`);
  const setup = [
    v.engine ? `engine ${v.engine}` : null,
    v.gpu ? `GPU ${v.gpu}` : null,
    v.runner_workers != null ? `${v.runner_workers} runner workers` : null,
    v.per_instance_timeout_s != null ? `${v.per_instance_timeout_s}s per-instance timeout` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const hv = v.harness_versions || {};
  // collapsed by default: the summary keeps the phrase (and a caveat-count teaser, so
  // the limits stay visible without opening anything — DESIGN_RULES)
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
        `${systemLabel(run, leg)} on ${datasetLabel(run)} (instance set ${dims.instance_set || "?"}), rig ${
          dims.rig || run.rig_id || run.hardware || "?"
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
        `standard ${run.standard || "?"} · dataset ${datasetLabel(run)} · instance set ${dims.instance_set || "?"} · legs ${legs.join(", ")}.`,
      ],
      [
        "Evidence?",
        node(
          "ul",
          {},
          ev.map((u) => node("li", {}, [node("a", { href: u }, [baseName(u)])])),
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
  const x = stats.resolved || 0;
  const n = run.n_instances || 0;
  const ci = wilson(x, n);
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
    if (wall == null) return "–";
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
  const aggregated = walls.size === 1 && walls.has("ALL");
  return card(`Per-instance results — ${leg}`, `${ids.length} instances, slowest wall first`, node("div", {}, [
    node("p", {}, [
      node("strong", { text: fmtResolved(x, n) }),
      ci ? ` · 95% CI ${fmtPct(ci[0])}–${fmtPct(ci[1])}` : "",
      ` · wall ${fmtWall(stats.wall_s)} · tokens ${fmtTokens(tokenTotal(stats))} · resolved/GPU-h ${fmtNum(stats.resolved_per_gpu_h)}`,
    ]),
    aggregated
      ? node("p", {
          className: "muted",
          text: "Per-instance wall times were not recorded for this leg — only the leg total — so the Wall column is empty.",
        })
      : null,
    table(["Instance", "Verdict", "Wall"], rows),
  ]));
}

/** Wall-time bars (top 15), longest first; direct labels, no chartjunk. */
function chartCard(run, leg) {
  const known = [...wallMap(run, leg).entries()]
    .filter(([inst]) => inst !== "ALL")
    .sort((a, b) => b[1] - a[1]);
  if (!known.length) return null;
  const top = known.slice(0, 15);
  const host = node("div", {});
  const el = card(
    `Wall time — ${leg}`,
    top.length < known.length ? `top ${top.length} of ${known.length} instances, longest first` : "one bar per instance, longest first",
    host,
  );
  barChart(host, {
    ariaLabel: `Wall time per instance for ${leg}, longest first`,
    rows: top.map(([inst, wall_s]) => ({ label: inst, value: wall_s })),
    format: fmtWall,
  });
  return el;
}

function detail(mount, site, id, params) {
  const run = (site.runs || []).find((r) => r.id === id);
  if (!run) return notFound(mount, id);
  const legs = legsOf(run);
  const leg = legs.includes(params.leg) ? params.leg : legs[0];
  mount.append(
    node("p", {}, [node("a", { href: "#/runs", text: "All runs" })]),
    node("header", { className: "view-head" }, [
      node("h1", { text: run.id }),
      node("p", {
        className: "view-sub",
        text: `${run.date || "?"} · ${systemLabel(run, leg)} · ${datasetLabel(run)}`,
      }),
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
  const chart = chartCard(run, leg);
  if (chart) mount.append(chart);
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
  if (parts.length) mount.append(node("p", { className: "muted fineprint", text: parts.join(" · ") }));
}

export function renderRuns(mount, { site, id, params }) {
  if (id) return detail(mount, site, id, params);
  mount.append(
    node("header", { className: "view-head" }, [
      node("h1", { text: "Runs" }),
      node("p", {
        className: "view-sub",
        text: "Every run we have published, newest first — open one for what ran, what it resolved, and the evidence.",
      }),
    ]),
  );
  const list = node("div", { id: "runlist" });
  mount.append(list);
  const runs = site.runs || [];
  if (!runs.length) {
    list.append(noRuns());
    return;
  }
  const sorted = [...runs].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  for (const r of sorted) list.append(runCard(r, site.generated));
}
