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
import { isSpeedRun, benchKind, depthLabel, depthRank } from "./throughput.js";

const GH = "https://github.com/raphaeldelors-code/harnessbench/blob/main/runs/";
const legsOf = (run) => (run.legs && run.legs.length ? run.legs : Object.keys(run.harnesses || {}));
const wallMap = (run, leg) => {
  const m = new Map();
  for (const w of (run.windows || {})[leg] || []) m.set(w.inst, w.wall_s);
  return m;
};
const baseName = (u) => u.slice(u.lastIndexOf("/") + 1);

const maxOf = (rows, key) => {
  const vals = rows.map((r) => r[key]).filter((v) => typeof v === "number");
  return vals.length ? Math.max(...vals) : null;
};

/** One fast-perf round: headline peak decode + kind chips, linking to the detail. */
function speedRoundCard(mr) {
  const model = mr.model || {};
  const dims = mr.dimensions || {};
  const rows = mr.rows || [];
  const peakTps = maxOf(rows, "tps");
  const peakPp = maxOf(rows, "pp");
  const depths = [...new Set(rows.map((r) => r.leg))];
  const status = `fast-perf ctx-depth sweep — peak ${peakTps != null ? fmtNum(peakTps, 1) : "–"} t/s decode`;
  return card(mr.title || mr.id, mr.date || null, node("div", { className: "rcard" }, [
    node("p", { className: "rcard__head" }, [
      node("span", { className: "rcard__em", text: "📈", role: "img", "aria-label": status, title: status }),
      node("span", { className: "rcard__num", text: peakTps != null ? fmtNum(peakTps, 1) : "–" }),
      node("span", { className: "rcard__lab", text: "t/s peak decode" }),
    ]),
    node("p", { className: "rcard__sys", text: model.slug || mr.id }),
    node("div", { className: "rcard__chips" }, [
      chip("⚡", "fast-perf", "bench kind — a throughput sweep, not an agent task run"),
      chip("📈", `${depths.length} depths`, "context depths measured, empty → 80% of the window"),
      peakPp != null ? chip("🚀", `${fmtNum(peakPp, 0)} t/s prefill`, "peak prefill speed across depths") : null,
      dims.rig ? chip("🖥", dims.rig, "rig — the hardware these numbers came from") : null,
    ]),
    node("p", { className: "muted fineprint", text: "Prefill and decode speed vs. context depth — open for the curves and the per-depth numbers." }),
    node("a", { className: "btn", href: `#/runs/${encodeURIComponent(mr.id)}` }, ["Open run detail"]),
  ]));
}

/** Fast-perf detail: stat band, per-depth table, manifest, notes, evidence. */
function speedModelDetail(mount, mr) {
  const model = mr.model || {};
  const dims = mr.dimensions || {};
  const rows = mr.rows || [];
  const peakTps = maxOf(rows, "tps");
  const peakPp = maxOf(rows, "pp");
  const depths = [...new Set(rows.map((r) => r.leg))];
  mount.append(
    node("header", { className: "view-head" }, [
      node("h1", { text: mr.title || mr.id }),
      node("p", {
        className: "view-sub",
        text: [mr.date, model.quant, `verdict ${mr.verdict || "?"}`, benchKind(mr)].filter(Boolean).join(" · "),
      }),
    ]),
  );
  const stat = (emoji, num, lab, title) =>
    node("div", { className: "rstat", title }, [
      node("span", { className: "rstat__em", text: emoji, "aria-hidden": "true" }),
      node("span", { className: "rstat__num", text: num }),
      node("span", { className: "rstat__lab", text: lab }),
    ]);
  mount.append(
    node("section", { className: "rband", "aria-label": "Headline numbers" }, [
      stat("⚡", peakTps != null ? `${fmtNum(peakTps, 1)} t/s` : "–", "peak decode", "highest decode speed across the measured depths"),
      stat("🚀", peakPp != null ? `${fmtNum(peakPp, 0)} t/s` : "–", "peak prefill", "highest prefill speed across the measured depths"),
      stat("📏", String(depths.length), "depths", "context-depth cells measured (empty → 80%)"),
    ]),
  );
  const sorted = [...rows].sort((a, b) => depthRank(a.leg) - depthRank(b.leg));
  mount.append(
    card("Throughput by depth", "one request at a time, backend timings", table(
      ["depth", "new prompt tokens", "prefill (t/s)", "decode (t/s)", "draft accepted"],
      sorted.map((r) => [
        depthLabel(r.leg),
        r.in_tok != null ? fmtInt(r.in_tok) : null,
        r.pp != null ? fmtNum(r.pp, 1) : null,
        r.tps != null ? fmtNum(r.tps, 1) : null,
        r.draft_acc != null && r.draft != null ? `${r.draft_acc}/${r.draft}` : null,
      ]),
    )),
  );
  mount.append(
    card("Manifest", mr.id, kv([
      ["model", model.slug || mr.id],
      ["quant", model.quant || null],
      ["bench kind", benchKind(mr)],
      ["harness", dims.harness || null],
      ["dataset", dims.dataset || null],
      ["rig", dims.rig || mr.hardware || null],
      ["config fingerprint", dims.config_fingerprint || null],
      ["instance set", dims.instance_set || null],
      ["standard", mr.standard || null],
    ])),
  );
  if (mr.notes) mount.append(card("Notes", null, node("p", { text: mr.notes })));
  mount.append(
    node("p", { className: "muted fineprint" }, [
      "Evidence: ",
      node("a", {
        href: `https://github.com/raphaeldelors-code/harnessbench/tree/main/runs/${encodeURIComponent(mr.id)}`,
        text: `runs/${mr.id} on main`,
      }),
    ]),
  );
  mount.append(
    node("p", {}, [
      node("a", { href: "#/throughput", text: "← Back to throughput" }),
      " · ",
      node("a", { href: "#/runs", text: "all runs" }),
    ]),
  );
}

// — model-lane rounds (site.model_runs, kind="model"): own card + detail.
// Merged into the #/runs list so the newest round is visible regardless of lane.
function modelRoundCard(mr) {
  if (isSpeedRun(mr)) return speedRoundCard(mr);
  const ag = mr.agentic || {};
  const x = ag.resolved || 0;
  const n = ag.n_instances || 0;
  const emoji = !n ? "📭" : x === n ? "🏆" : x > 0 ? "✅" : "❌";
  const status = !n ? "no instances recorded" : `resolved — ${fmtResolved(x, n)}`;
  const dims = mr.dimensions || {};
  const rig = dims.rig || mr.hardware;
  const perf = ag.perf || {};
  const facts = [
    ag.gpu_hours != null ? `⏱ ${fmtNum(ag.gpu_hours, 2)} GPU-h` : null,
    ag.resolved_per_gpu_h != null ? `⚡ ${fmtNum(ag.resolved_per_gpu_h, 2)} resolved/GPU-h` : null,
    perf.cache_pct != null ? `🎯 ${fmtNum(perf.cache_pct, 1)}% cache` : null,
  ].filter(Boolean);
  return card(mr.title || mr.id, mr.date || null, node("div", { className: "rcard" }, [
    node("p", { className: "rcard__head" }, [
      node("span", { className: "rcard__em", text: emoji, role: "img", "aria-label": status, title: status }),
      node("span", { className: "rcard__num", text: fmtResolved(x, n) }),
      node("span", { className: "rcard__lab", text: "resolved" }),
    ]),
    node("p", { className: "rcard__sys", text: mr.model?.slug || mr.id }),
    node("div", { className: "rcard__chips" }, [
      chip("🧪", "model lane", "model-lane round — one model x one harness, not a head-to-head cohort"),
      dims.dataset ? chip("📋", dims.dataset, "dataset — the instance source this run used") : null,
      rig ? chip("🖥", rig, "rig — the hardware every number on this card came from") : null,
      dims.harness ? chip("🤖", dims.harness, "harness — the agent that ran the tasks") : null,
    ]),
    facts.length ? node("p", { className: "muted fineprint", text: facts.join(" · ") }) : null,
    node("a", { className: "btn", href: `#/runs/${encodeURIComponent(mr.id)}` }, ["Open run detail"]),
  ]));
}

function modelDetail(mount, mr) {
  if (isSpeedRun(mr)) return speedModelDetail(mount, mr);
  const ag = mr.agentic || {};
  const dims = mr.dimensions || {};
  const perf = ag.perf || {};
  mount.append(
    node("header", { className: "view-head" }, [
      node("h1", { text: mr.title || mr.id }),
      node("p", {
        className: "view-sub",
        text: [mr.date, mr.model?.quant, `verdict ${mr.verdict || "?"}`].filter(Boolean).join(" · "),
      }),
    ]),
  );
  const stat = (emoji, num, lab, title) =>
    node("div", { className: "rstat", title }, [
      node("span", { className: "rstat__em", text: emoji, "aria-hidden": "true" }),
      node("span", { className: "rstat__num", text: num }),
      node("span", { className: "rstat__lab", text: lab }),
    ]);
  mount.append(
    node("section", { className: "rband", "aria-label": "Headline numbers" }, [
      stat("✅", fmtResolved(ag.resolved || 0, ag.n_instances || 0), "resolved", "instances the agent solved outright"),
      stat("⏱", ag.gpu_hours != null ? `${fmtNum(ag.gpu_hours, 2)} h` : "–", "GPU-hours", "sum of per-trial GPU time"),
      stat("⚡", ag.resolved_per_gpu_h != null ? fmtNum(ag.resolved_per_gpu_h, 2) : "–", "resolved/GPU-h", "efficiency — resolved per GPU-hour"),
      perf.cache_pct != null
        ? stat("🎯", `${fmtNum(perf.cache_pct, 1)}%`, "cache hit", "share of input tokens served from KV cache")
        : null,
    ]),
  );
  mount.append(
    card("Manifest", mr.id, kv([
      ["model", mr.model?.slug || mr.id],
      ["quant", mr.model?.quant || null],
      ["harness", dims.harness || null],
      ["dataset", dims.dataset || null],
      ["rig", dims.rig || mr.hardware || null],
      ["config fingerprint", dims.config_fingerprint || null],
      ["instance set", dims.instance_set || null],
      ["standard", mr.standard || null],
      ["baseline", mr.baseline || null],
    ])),
  );
  mount.append(
    card("Tokens & limits", null, kv([
      ["input tokens", perf.in_tokens != null ? fmtInt(perf.in_tokens) : null],
      ["output tokens", perf.out_tokens != null ? fmtInt(perf.out_tokens) : null],
      ["errored trials", perf.errors != null ? fmtInt(perf.errors) : null],
      ["phase wall", perf.phase_wall_s != null ? fmtWall(perf.phase_wall_s) : null],
    ])),
  );
  if (mr.notes) mount.append(card("Notes", null, node("p", { text: mr.notes })));
  const pi = ag.per_instance || [];
  if (pi.length) {
    mount.append(
      card(`Per-instance (${pi.length})`, null,
        table(["instance", "result", "credit"], pi.map((p) => [p.instance, p.result, p.credit != null ? fmtNum(p.credit, 2) : null]))),
    );
  }
  mount.append(
    node("p", { className: "muted fineprint" }, [
      "Evidence: ",
      node("a", {
        href: `https://github.com/raphaeldelors-code/harnessbench/tree/main/runs/${encodeURIComponent(mr.id)}`,
        text: `runs/${mr.id} on main`,
      }),
    ]),
  );
  mount.append(node("p", {}, [node("a", { href: "#/runs", text: "← Back to all runs" })]));
}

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
  if (id) {
    const mr = (site.model_runs || []).find((m) => m.id === id);
    if (mr) return modelDetail(mount, mr);
    return detail(mount, site, id, params);
  }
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
  const runs = [...(site.runs || []), ...(site.model_runs || [])];
  if (!runs.length) {
    list.append(noRuns());
    return;
  }
  const sorted = [...runs].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  for (const r of sorted) list.append(r.kind === "model" ? modelRoundCard(r) : runCard(r, site.generated));
}
