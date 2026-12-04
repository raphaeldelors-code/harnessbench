// runs.js — the record page: every run this rig has measured, filtered by chips that live in the
// URL hash. The coverage matrix drops filtered links here; pre-standard runs stay visible but
// muted and read-only. One run id or instance in the hash delegates to rundetail.js.

import { setState, toggleParam } from "./state.js";
import { node, setCrumbs, siteData, submenu } from "./main.js";
import { allRuns, modelName, split } from "./ui.js";
import { renderDetail, renderInstance } from "./rundetail.js";

/** Each filter lists the values a run offers; a run matches when ANY of its values is selected. */
const FILTERS = [
  ["harness", (r) => (r.kind === "harness" ? Object.keys(r.harnesses || {}) : [r.dimensions?.harness].filter(Boolean))],
  ["model", (r) => [modelName(r)].filter((m) => m !== "?")],
  ["rig", (r) => [r.rig_id || r.hardware || r.dimensions?.rig].filter(Boolean)],
  ["dataset", (r) => [r.dataset?.name || r.dimensions?.dataset].filter((d) => d && d !== "unknown")],
  ["standard", (r) => [r.standard].filter(Boolean)],
];

function matches(r, params) {
  if ((params.kind === "harness" || params.kind === "model") && r.kind !== params.kind) return false;
  for (const [key, values] of FILTERS) {
    const on = split(params[key]);
    if (on.length && !values(r).some((v) => on.includes(v))) return false;
  }
  if (params.from && String(r.date || "") < params.from) return false;
  if (params.to && String(r.date || "") > params.to) return false;
  return true;
}

const activeCount = (params) =>
  ["harness", "model", "rig", "dataset", "standard", "from", "to"].filter((k) => Boolean(params[k])).length +
  (params.kind ? 1 : 0);

function filterCard(site, state) {
  const groups = FILTERS.map(([key, values]) => {
    const options = [...new Set(allRuns(site).flatMap(values))].sort();
    if (!options.length) return null;
    const on = split(state.params[key]);
    return node("div", { className: "row" }, [
      node("span", { className: "muted small", text: key }),
      node(
        "div",
        { className: "chips" },
        options.map((v) =>
          node("button", {
            type: "button",
            className: "chip",
            "aria-pressed": String(on.includes(v)),
            onclick: () => toggleParam(key, v),
            text: v,
          }),
        ),
      ),
    ]);
  });
  const date = (which) =>
    node("label", { className: "row small muted" }, [
      which,
      node("input", {
        type: "date",
        value: state.params[which] || "",
        "aria-label": which === "from" ? "earliest run date" : "latest run date",
        onchange: (e) => setState({ [which]: e.target.value }),
      }),
    ]);
  groups.push(
    node("div", { className: "row" }, [
      node("span", { className: "muted small", text: "date" }),
      date("from"),
      date("to"),
    ]),
  );
  return node("section", { className: "card" }, [
    node("div", { className: "card__head" }, [
      node("h2", { className: "chart__title", text: "Filters" }),
      node("span", { className: "card__note", text: "chips are links — the hash is the state" }),
    ]),
    ...groups,
  ]);
}

function runCard(r) {
  const d = r.dimensions || {};
  const legs = Object.keys(r.harnesses || {}).length;
  const outcome =
    r.kind === "harness"
      ? `${Object.values(r.harnesses || {}).reduce((n, l) => n + (l.resolved || 0), 0)} resolved across ${legs} harnesses · ${r.n_instances ?? "?"} instances`
      : r.agentic
        ? `${r.agentic.resolved}/${r.agentic.n_instances} resolved (agentic)`
        : r.title || `${r.n_rows || 0} serving rows · ${r.verdict || "INFO"}`;
  return node("article", { className: "card" }, [
    node("div", { className: "card__head" }, [
      node("h3", { className: "chart__title" }, node("a", { href: `#/runs/${encodeURIComponent(r.id)}`, text: r.id })),
      node("span", { className: "row" }, [
        node("span", { className: "pill pill--mono", text: r.kind }),
        node("span", { className: `pill ${r.standard === "v2" ? "pill--ok" : "pill--warn"}`, text: r.standard }),
      ]),
    ]),
    node("p", {
      className: "muted small",
      text: `${modelName(r)} · ${r.rig_id || r.hardware || "?"} · ${r.dataset?.name || d.dataset || "?"} · ${r.date}`,
    }),
    node("p", { className: "small", text: outcome }),
    r.notes ? node("p", { className: "muted small", text: r.notes }) : null,
  ]);
}

function renderList(state, site, mount) {
  const matched = allRuns(site)
    .filter((r) => matches(r, state.params))
    .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  const n = activeCount(state.params);
  setCrumbs([{ label: "Runs", href: "#/runs" }]);
  submenu(
    n ? "Filters" : "",
    n
      ? [
          node("span", { className: "muted small", text: `${n} active` }),
          node("button", {
            type: "button",
            className: "chip",
            text: "clear all",
            onclick: () =>
              setState({ harness: "", model: "", rig: "", dataset: "", standard: "", from: "", to: "", kind: "" }),
          }),
        ]
      : [],
  );
  mount.replaceChildren(filterCard(site, state));
  if (!matched.length) {
    mount.append(
      node("div", { className: "empty" }, [
        node("p", { className: "empty__title", text: "No runs match" }),
        node("p", { text: "Loosen the filters, or produce a run with `hb profile run` on the rig." }),
      ]),
    );
    return;
  }
  const current = matched.filter((r) => r.standard === "v2");
  const legacy = matched.filter((r) => r.standard !== "v2");
  if (current.length)
    mount.append(
      node("div", { className: "card__head" }, [
        node("h2", { className: "chart__title", text: `Current standard — ${current.length}` }),
        node("span", { className: "card__note", text: "written to record v2; eligible for controlled comparison" }),
      ]),
      node("div", { className: "stack" }, current.map(runCard)),
    );
  if (legacy.length)
    mount.append(
      node("section", { className: "legacy" }, [
        node("h2", { text: `Legacy — ${legacy.length} pre-standard run${legacy.length === 1 ? "" : "s"}` }),
        node("p", {
          className: "muted small",
          text:
            "Their dimensions were inferred from files that never measured them, so they never enter a controlled " +
            "comparison. Read-only, but the numbers are the numbers.",
        }),
        node("div", { className: "stack" }, legacy.map(runCard)),
      ]),
    );
}

export function render(state) {
  const site = siteData();
  const mount = document.getElementById("runsMount");
  if (!site || !mount) return;
  const seg = state.segments || [];
  const run = seg.length ? allRuns(site).find((r) => r.id === seg[0]) : null;
  if (!run) return renderList(state, site, mount);
  if (seg[1]) return renderInstance(run, seg[1], mount);
  return renderDetail(run, mount);
}
