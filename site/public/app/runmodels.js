// runmodels.js — model-lane archive cards and their agentic/ctx-sweep detail branches.

import {
  node,
  card,
  kv,
  table,
  fmtResolved,
  fmtWall,
  fmtNum,
  fmtInt,
  chip,
} from "./ui.js";
import { isSpeedRun, benchKind, depthLabel, depthRank } from "./throughput.js";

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
export function modelRoundCard(mr) {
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

export function modelDetail(mount, mr) {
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
