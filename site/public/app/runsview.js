// runsview.js — #/runs (list, newest first) and #/runs/<id> (detail). The shell
// commit renders the frame: an honest list of run links and a basic detail card;
// the run cards and the full 7-question detail land in the runs-view commit.

import { node, card, kv, noRuns } from "./ui.js";

function notFound(mount, id) {
  mount.append(
    card(
      "⚠️ No such run",
      null,
      node("div", {}, [
        node("p", { text: `There is no run with id "${id}" in site.json. It may have been renamed, or the link is stale.` }),
        node("p", {}, [node("a", { href: "#/runs", text: "Back to all runs" })]),
      ]),
    ),
  );
}

function detail(mount, site, id) {
  const run = (site.runs || []).find((r) => r.id === id);
  if (!run) return notFound(mount, id);
  const legs = Object.keys(run.harnesses || {});
  mount.append(
    card(
      run.id,
      run.date || null,
      kv([
        ["Model", run.model],
        ["Standard", run.standard],
        ["Dataset", run.dataset && run.dataset.name],
        ["Hardware", run.hardware],
        ["Legs", legs.length ? legs.join(", ") : null],
        ["Instances", run.n_instances],
      ]),
    ),
  );
}

export function renderRuns(mount, { site, id }) {
  const runs = site.runs || [];
  mount.append(
    node("header", { className: "view-head" }, [
      node("h1", { text: id ? "Run" : "Runs" }),
      node("p", {
        className: "view-sub",
        text: "Every run we have published, newest first — open one for the full story: what ran, what it resolved, and the evidence.",
      }),
    ]),
  );
  if (id) return detail(mount, site, id);
  const list = node("div", { id: "runlist", className: "runlist" });
  mount.append(list);
  if (!runs.length) {
    list.append(noRuns());
    return;
  }
  const sorted = [...runs].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  list.append(
    node("ul", { className: "runlinks" }, sorted.map((r) => node("li", {}, [
      node("a", { href: `#/runs/${encodeURIComponent(r.id)}` }, [
        `${r.id} — ${r.model || "?"} · ${r.date || "?"}`,
      ]),
    ]))),
  );
}