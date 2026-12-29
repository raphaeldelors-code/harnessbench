// main.js — one fetch of data/site.json, the three-view hash router, active nav,
// footer, and the window.__errs error contract. Render failures stay visible and are
// recorded rather than disappearing into the console.

import { current, subscribe } from "./state.js";
import { node, card } from "./ui.js";
import { renderResults } from "./results.js";
import { renderRuns } from "./runsview.js";
import { renderMethod } from "./method.js";

const VIEWS = { results: renderResults, runs: renderRuns, method: renderMethod };

let site = null;
let lastKey = "";

function recordError(err) {
  const message = String((err && err.message) || err || "Unknown render error");
  window.__errs.push(message);
  return message;
}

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

function focusRoute(mount) {
  const target = mount.querySelector("h1") || mount;
  target.tabIndex = -1;
  target.setAttribute("data-route-focus", "true");
  target.focus({ preventScroll: true });
}

function route() {
  const mount = document.getElementById("view");
  let key;
  try {
    // The retired top-level lane is an archive redirect, never a Results alias.
    if (location.hash.replace(/^#\/?/, "").split("?")[0] === "throughput") {
      location.hash = "#/runs";
      return;
    }
    const { view, id, params } = current();
    // Leg and other deep-link params are separate routes for focus and scroll purposes.
    key = `${view}/${id || ""}?${new URLSearchParams(params).toString()}`;
    markNav(view);
    mount.replaceChildren();
    (VIEWS[view] || renderResults)(mount, { site, id, params });
  } catch (err) {
    recordError(err);
    mount.replaceChildren(errorCard("This view failed to render", String((err && err.message) || err)));
  }
  if (key !== undefined && key !== lastKey) {
    const routeChanged = lastKey !== "";
    lastKey = key;
    window.scrollTo(0, 0);
    if (routeChanged) focusRoute(mount);
  }
}

async function boot() {
  const view = document.getElementById("view");
  // The skip link intercepts its own click so the hash router never sees "#view".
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
    recordError(err);
    paintFooter();
    view.replaceChildren(errorCard("site.json did not load", String((err && err.message) || err)));
    return;
  }
  paintFooter();
  subscribe(route);
  if (!location.hash || location.hash === "#") location.hash = "#/results";
  else route();
  // Charts size themselves to their hosts; re-render (debounced) on viewport changes.
  let t = 0;
  window.addEventListener("resize", () => {
    clearTimeout(t);
    t = setTimeout(route, 150);
  });
}

boot();
