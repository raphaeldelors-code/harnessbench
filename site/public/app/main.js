// main.js — the shell: one fetch of data/site.json, the hash router, header active
// state, footer. Views are modules; the shell never touches view internals. Every
// render is wrapped so a broken view degrades to an honest card instead of a console
// error (zero console errors with empty data is a hard acceptance criterion).

import { current, subscribe } from "./state.js";
import { node, card } from "./ui.js";
import { renderResults } from "./results.js";
import { renderRuns } from "./runsview.js";
import { renderMethod } from "./method.js";
import { renderThroughput } from "./throughput.js";

const VIEWS = { results: renderResults, throughput: renderThroughput, runs: renderRuns, method: renderMethod };

let site = null;
let lastKey = "";

function errorCard(what, detail) {
  return card(
    `⚠️ ${what}`,
    null,
    node("div", {}, [
      node("p", { text: "The page stays usable; this panel is the only thing that failed." }),
      node("details", {}, [node("summary", { text: "technical detail" }), node("pre", { text: detail })]),
    ]),
  );
}

function paintFooter() {
  const foot = document.getElementById("foot");
  foot.replaceChildren(
    `generated ${site && site.generated ? site.generated : "unknown time"} from `,
    node("a", { href: "data/site.json", text: "site.json" }),
  );
}

function markNav(view) {
  for (const a of document.querySelectorAll("nav a[data-view]")) {
    if (a.dataset.view === view) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
}

function route() {
  const mount = document.getElementById("view");
  let key;
  try {
    // current() can throw (a malformed %-encoding in the hash) — that is a render
    // failure too, so it must land inside the try or the page dies with a console error
    const { view, id, params } = current();
    key = `${view}/${id || ""}`;
    markNav(view);
    mount.replaceChildren();
    (VIEWS[view] || renderResults)(mount, { site, id, params });
  } catch (err) {
    mount.replaceChildren(errorCard("This view failed to render", String((err && err.message) || err)));
  }
  if (key !== undefined && key !== lastKey) {
    lastKey = key;
    window.scrollTo(0, 0);
  }
}

async function boot() {
  const view = document.getElementById("view");
  // The skip link intercepts its own click: a bare href="#view" would feed "#view" to
  // the hash router, which cannot parse it and would silently re-route to results.
  const skip = document.querySelector("a.skip");
  if (skip)
    skip.addEventListener("click", (e) => {
      e.preventDefault();
      view.tabIndex = -1;
      view.focus();
    });
  try {
    const res = await fetch("data/site.json", { cache: "no-cache" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    site = await res.json();
  } catch (err) {
    paintFooter();
    view.replaceChildren(errorCard("site.json did not load", String((err && err.message) || err)));
    return;
  }
  paintFooter();
  subscribe(route);
  if (!location.hash || location.hash === "#") location.hash = "#/results";
  else route();
  // charts size themselves to the viewport; re-render (debounced) when it changes
  let t = 0;
  window.addEventListener("resize", () => {
    clearTimeout(t);
    t = setTimeout(route, 150);
  });
}

boot();
