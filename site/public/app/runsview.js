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
  emptyState,
  flags,
  systemLabel,
  datasetLabel,
  NOT_RECORDED,
} from "./ui.js";
import { renderHarnessDetail } from "./runsdetail.js";
import { modelDetail, modelRoundCard } from "./runmodels.js";
import { laneIndexes } from "./laneindex.js";
import { buildHash, navigate } from "./state.js";
import { FILTER_TYPES, filterRuns, normalizeFilterType } from "./runfilters.js";

const legsOf = (run) =>
  run.legs && run.legs.length ? run.legs : Object.keys(run.harnesses || {});
const GH_BLOB = "https://github.com/raphaeldelors-code/harnessbench/blob/main/runs/";
const FILTER_LABELS = {
  all: ["📚", "All runs"],
  "task-success": ["✅", "Task success"],
  "harness-comparison": ["🤖", "Harness comparison"],
  "context-depth": ["⚡", "Context depth"],
};

const runsFilterHash = (type, q) =>
  buildHash({ view: "runs", params: { type, q } });

function runFilterControls(params, shown, total) {
  const type = normalizeFilterType(params.type);
  const q = String(params.q ?? "");
  const typeLinks = FILTER_TYPES.map((value) => {
    const [emoji, label] = FILTER_LABELS[value];
    return node("a", {
      className: `run-filters__type${value === type ? " is-active" : ""}`,
      href: runsFilterHash(value, q),
      "aria-current": value === type ? "true" : null,
    }, [
      node("span", { text: emoji, "aria-hidden": "true" }),
      ` ${label}`,
    ]);
  });
  const form = node("form", { className: "run-filters__search", role: "search" }, [
    node("label", { className: "run-filters__label", for: "run-filter-q" }, [
      node("span", { text: "🔎", "aria-hidden": "true" }),
      " Search model, run ID, dataset or harness",
    ]),
    node("input", {
      id: "run-filter-q",
      name: "q",
      type: "search",
      value: q,
      placeholder: "Model or run ID",
      autocomplete: "off",
    }),
    node("button", { className: "btn run-filters__submit", type: "submit", text: "Search" }),
  ]);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const query = form.querySelector("input[name=\"q\"]").value;
    navigate(runsFilterHash(type, query));
  });
  return node("section", { className: "run-filters", "aria-label": "Filter runs" }, [
    node("div", { className: "run-filters__types", role: "group", "aria-label": "Benchmark type" }, typeLinks),
    form,
    node("div", { className: "run-filters__actions" }, [
      node("a", { className: "btn run-filters__clear", href: "#/runs", text: "↺ Clear filters" }),
    ]),
    node("p", { className: "run-filters__count", role: "status", text: `Showing ${shown} of ${total} runs` }),
  ]);
}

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
  params = params || {};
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
  const harnessRuns = Array.isArray(site.runs) ? site.runs : [];
  const modelRuns = Array.isArray(site.model_runs) ? site.model_runs : [];
  const entries = [
    ...harnessRuns.map((run, index) => ({ run, lane: "harness", index })),
    ...modelRuns.map((run, index) => ({ run, lane: "model", index })),
  ];
  entries.sort((a, b) => {
    const date = String(b.run?.date ?? "").localeCompare(String(a.run?.date ?? ""));
    if (date) return date;
    const runId = String(a.run?.id ?? "").localeCompare(String(b.run?.id ?? ""));
    if (runId) return runId;
    const lane = a.lane.localeCompare(b.lane);
    return lane || a.index - b.index;
  });
  const visible = filterRuns(entries, params);
  const filtersActive = normalizeFilterType(params.type) !== "all" || String(params.q ?? "").trim().length > 0;
  mount.append(runFilterControls(params, visible.length, entries.length));
  const list = node("div", { id: "runlist" });
  mount.append(list);
  if (!entries.length) list.append(noRuns());
  else if (!visible.length) {
    list.append(emptyState("🔎", "No runs match these filters. Try another search or clear the filters.", {
      text: "Clear filters",
      href: "#/runs",
    }));
  }
  for (const entry of visible) {
    list.append(entry.lane === "model" ? modelRoundCard(entry.run) : runCard(entry.run, site.generated));
  }
  mount.append(laneIndexes(site, filtersActive ? { visibleEntries: visible } : {}));
}
