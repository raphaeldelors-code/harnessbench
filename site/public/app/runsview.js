// runsview.js — #/runs routing and the merged, newest-first archive receipts.

import {
  node,
  card,
  fmtResolved,
  chip,
  smallSampleCI,
  outcomeEmoji,
  outcomeLabel,
  noRuns,
  flags,
  systemLabel,
  datasetLabel,
  NOT_RECORDED,
} from "./ui.js";
import { renderHarnessDetail } from "./runsdetail.js";
import { modelDetail, modelRoundCard } from "./runmodels.js";
import { laneIndexes } from "./laneindex.js";

const legsOf = (run) =>
  run.legs && run.legs.length ? run.legs : Object.keys(run.harnesses || {});
const GH_BLOB = "https://github.com/raphaeldelors-code/harnessbench/blob/main/runs/";

const archiveMeta = (lane, run) =>
  node("p", { className: "rcard__meta" }, [
    node("span", { className: "rcard__lane", text: `${lane} lane` }),
    " ",
    node("span", { className: "rcard__date", text: run.date || NOT_RECORDED }),
  ]);

const harnessCounts = (run, legs) => {
  if (!legs.length) {
    const result = fmtResolved(null, run.n_instances);
    const interval = smallSampleCI(null, run.n_instances);
    return `resolved ${result}${interval ? ` · ${interval}` : ""}`;
  }
  return legs.map((leg) => {
    const stats = (run.harnesses || {})[leg] || {};
    const result = fmtResolved(stats.resolved, run.n_instances);
    const interval = smallSampleCI(stats.resolved, run.n_instances);
    return `${leg}: ${result}${interval ? ` · ${interval}` : ""}`;
  }).join("; ");
};

// One receipt per harness entry. Every leg keeps its own outcome symbol and label.
function runCard(run, generated) {
  const legs = legsOf(run);
  const n = run.n_instances;
  const legStatuses = legs.map((leg) => {
    const stats = (run.harnesses || {})[leg] || {};
    const x = stats.resolved;
    const options = {
      unresolved: stats.unresolved,
      empty: stats.empty,
      partial: stats.partial,
    };
    return { leg, x, emoji: outcomeEmoji(x, n, options), label: outcomeLabel(x, n, options) };
  });
  const single = legStatuses.length === 1;
  const current = legStatuses[0] || {};
  const resolved = single ? fmtResolved(current.x, n) : null;
  const receiptResolved = (x) => {
    const result = fmtResolved(x, n);
    const interval = smallSampleCI(x, n);
    return `${result}${interval ? ` · ${interval}` : ""}`;
  };
  const status = legStatuses.length
    ? legStatuses.map((s) => `${s.emoji} ${s.leg}: ${s.label} — ${receiptResolved(s.x)}`).join("; ")
    : `📭 not recorded — ${receiptResolved(null)}`;
  const emoji = single
    ? current.emoji || "📭"
    : legStatuses.map((s) => s.emoji).join(" ") || "📭";
  const rig = run.dimensions?.rig || run.rig_id || run.hardware;
  const system = systemLabel(run, single ? legs[0] : null) +
    (legs.length > 1 ? ` (${legs.join(", ")})` : "");
  return card(run.id || NOT_RECORDED, null, node("div", { className: "rcard", "data-run-id": run.id, "data-lane": "harness" }, [
    archiveMeta("harness", run),
    node("p", { className: "rcard__head" }, [
      node("span", { className: "rcard__em", text: emoji, role: "img", "aria-label": status, title: status }),
      node("span", { className: "rcard__num", text: single ? resolved : legs.length ? String(legs.length) : NOT_RECORDED }),
      node("span", { className: "rcard__lab", text: single ? "resolved" : "legs" }),
    ]),
    node("p", { className: "rcard__sys", text: system }),
    node("p", { className: "rcard__counts rcard__status", text: status }),
    node("p", { className: "rcard__counts", text: harnessCounts(run, legs) }),
    node("div", { className: "rcard__chips" }, [
      chip("📋", datasetLabel(run), "dataset — the instance source this run used"),
      rig ? chip("🖥", rig, "rig — the hardware every number on this card came from") : null,
      run.standard
        ? chip("📏", `standard ${run.standard}`, "manifest standard — v2 rows are comparable; pre-standard rows are historical")
        : null,
    ]),
    flags(run, generated).length ? node("p", { className: "badge-row" }, flags(run, generated)) : null,
    node("p", { className: "receipt-links" }, [
      node("a", { className: "btn", href: `#/runs/${encodeURIComponent(run.id)}` }, ["Open run detail"]),
      node("a", { className: "target-link", href: `${GH_BLOB}${encodeURIComponent(run.id)}/run.json` }, ["Raw evidence"]),
    ]),
  ]));
}

export function renderRuns(mount, { site, id, params = {} }) {
  site = site || {};
  if (id) {
    const mr = (Array.isArray(site.model_runs) ? site.model_runs : []).find((run) => run?.id === id);
    if (mr) return modelDetail(mount, mr);
    return renderHarnessDetail(mount, site, id, params || {});
  }
  mount.append(
    node("header", { className: "view-head" }, [
      node("h1", { text: "Runs" }),
      node("p", {
        className: "view-sub",
        text: "Every published run, newest first — open one for its measurements and evidence.",
      }),
    ]),
  );
  const list = node("div", { id: "runlist" });
  mount.append(list);
  const harnessRuns = Array.isArray(site.runs) ? site.runs : [];
  const modelRuns = Array.isArray(site.model_runs) ? site.model_runs : [];
  const entries = [
    ...harnessRuns.map((run, index) => ({ run, lane: "harness", index })),
    ...modelRuns.map((run, index) => ({ run, lane: "model", index })),
  ];
  if (!entries.length) list.append(noRuns());
  entries.sort((a, b) => {
    const date = String(b.run?.date ?? "").localeCompare(String(a.run?.date ?? ""));
    if (date) return date;
    const runId = String(a.run?.id ?? "").localeCompare(String(b.run?.id ?? ""));
    if (runId) return runId;
    const lane = a.lane.localeCompare(b.lane);
    return lane || a.index - b.index;
  });
  for (const entry of entries) {
    list.append(entry.lane === "model" ? modelRoundCard(entry.run) : runCard(entry.run, site.generated));
  }
  mount.append(laneIndexes(site));
}
