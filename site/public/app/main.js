// main.js — the app shell: one fetch of site.json, one hash router, one view on screen.
//
// The shell owns the frame (rig badge, view nav, lane filter, submenu slot, breadcrumbs,
// footer) and the route; each view module owns only what goes in its mount. No view keeps
// view state of its own — the URL hash is the state (state.js), so every screen is a
// shareable link and survives a reload or the back button.

import { setState, subscribe, views } from "./state.js";
import { render as renderOverview } from "./overview.js";
import { render as renderCompare } from "./compare.js";
import { render as renderRuns } from "./runs.js";
import { render as renderRig } from "./rig.js";
import { render as renderMethodology } from "./methodology.js";

const VIEW_LABEL = {
  overview: "Overview",
  compare: "Compare",
  runs: "Runs",
  rig: "Rig",
  methodology: "Methodology",
};

/**
 * view -> render(state), built from each view module's exported `render`. Every view in
 * state.js has an entry. (The shell imports the view modules directly rather than letting
 * them self-register: a self-registering module would run before this file's bindings are
 * initialised.)
 */
const renderers = {
  overview: renderOverview,
  compare: renderCompare,
  runs: renderRuns,
  rig: renderRig,
  methodology: renderMethodology,
};

let site = null;

/** site.json, once fetched. Every view reads the same object; nothing re-fetches. */
export function siteData() {
  return site;
}

/** Build an element. `text` sets text, `dataset` merges; aria-, data-, and style prefixes use setAttribute. */
export function node(tag, props = {}, kids = []) {
  const made = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === "text") made.textContent = String(value);
    else if (key === "dataset") Object.assign(made.dataset, value);
    // style has no setter (assigning throws in strict mode), so it goes through setAttribute
    else if (key.startsWith("aria-") || key.startsWith("data-") || key === "style")
      made.setAttribute(key, value);
    else made[key] = value;
  }
  const push = (k) => {
    if (k === null || k === undefined || k === false) return;
    if (Array.isArray(k)) {
      k.forEach(push);
      return;
    }
    made.append(k.nodeType ? k : document.createTextNode(String(k)));
  };
  [].concat(kids).forEach(push);
  return made;
}

/** The sticky bar under the nav: a view's own controls, kept on screen while it scrolls. */
export function submenu(label, controls) {
  const bar = document.getElementById("submenu");
  const parts = (controls || []).filter(Boolean);
  bar.replaceChildren(
    ...(label ? [node("span", { className: "label", text: label })] : []),
    ...parts,
  );
  bar.hidden = !parts.length;
  return bar;
}

/** Breadcrumb trail: [{label, href}] — the last item has no href. One item hides the bar. */
export function setCrumbs(trail) {
  const nav = document.getElementById("crumbs");
  const items = (trail || []).filter((item) => item && item.label);
  nav.hidden = items.length < 2;
  const kids = [];
  items.forEach((item, i) => {
    if (i) kids.push(node("span", { "aria-hidden": "true", text: "›" }));
    kids.push(
      item.href && i < items.length - 1
        ? node("a", { href: item.href, text: item.label })
        : node("span", { "aria-current": "step", text: item.label }),
    );
  });
  nav.replaceChildren(...kids);
}

function laneOf(state) {
  const kind = state.params.kind;
  return kind === "harness" || kind === "model" ? kind : "all";
}

/** The lane filter is first-class because the two lanes never answer the same question. */
function paintLane(kind) {
  for (const button of document.querySelectorAll("#laneFilter button")) {
    button.setAttribute("aria-pressed", String(button.dataset.kind === kind));
  }
}

function showView(view) {
  for (const name of views) {
    const section = document.getElementById(`view-${name}`);
    if (section) section.hidden = name !== view;
  }
  for (const link of document.querySelectorAll("#mainNav a")) {
    if (link.dataset.view === view) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  document.title = `${VIEW_LABEL[view]} — harnessbench`;
}

/** The rig badge is the shortest honest answer to "is this number from my machine". */
function paintRigBadge() {
  const badge = document.getElementById("rigBadge");
  const generations = [...(site.generations || [])].sort((a, b) => a.generation - b.generation);
  const currentGen = generations[generations.length - 1];
  if (!currentGen) {
    badge.textContent = "no rig recorded";
    return;
  }
  const gpu = String(currentGen.gpu?.model || "").replace(/^NVIDIA\s+GeForce\s+/i, "");
  badge.replaceChildren(
    document.createTextNode(`gen ${currentGen.generation} · `),
    node("b", { text: currentGen.id }),
    document.createTextNode(gpu ? ` · ${gpu}` : ""),
  );
  badge.title =
    `${currentGen.id}, effective ${currentGen.effective_from}` +
    (generations.length > 1 ? ` — ${generations.length} generations recorded` : "");
}

function paintFooter() {
  const runs = site.runs || [];
  const modelRuns = site.model_runs || [];
  const legacy = [...runs, ...modelRuns].filter((run) => run.standard !== "v2").length;
  const when = String(site.generated || "").replace("T", " ").slice(0, 16);
  document.getElementById("foot").replaceChildren(
    node("span", { text: `site.json generated ${when} UTC` }),
    node("span", { text: `${runs.length} harness-lane · ${modelRuns.length} model-lane runs` }),
    legacy
      ? node("span", { text: `${legacy} predate the standard and are kept read-only` })
      : node("span", { text: "every run is written to the current standard" }),
    node("span", { text: "static site: one JSON file, no server, no build step" }),
  );
}

function route(state) {
  showView(state.view);
  paintLane(laneOf(state));
  setCrumbs([{ label: VIEW_LABEL[state.view], href: `#/${state.view}` }]);
  const empty = document.getElementById("compareEmpty");
  if (empty) empty.hidden = (site.cohorts || []).length > 0;
  const render = renderers[state.view];
  if (render) render(state);
}

async function boot() {
  const response = await fetch("data/site.json");
  site = await response.json();
  paintRigBadge();
  paintFooter();
  for (const button of document.querySelectorAll("#laneFilter button")) {
    button.addEventListener("click", () => {
      // "Both lanes" clears the param rather than writing kind=all, so the hash stays canonical
      setState({ kind: button.dataset.kind === "all" ? "" : button.dataset.kind });
    });
  }
  subscribe(route);
}

boot();
