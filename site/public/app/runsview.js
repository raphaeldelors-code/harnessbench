// runsview.js — #/runs routing and the merged archive list. Harness details are
// delegated to runsdetail.js; model cards and details are delegated to runmodels.js.

import {
  node,
  card,
  fmtResolved,
  chip,
  noRuns,
  flags,
  systemLabel,
  datasetLabel,
} from "./ui.js";
import { renderHarnessDetail } from "./runsdetail.js";
import { modelDetail, modelRoundCard } from "./runmodels.js";

const legsOf = (run) => (run.legs && run.legs.length ? run.legs : Object.keys(run.harnesses || {}));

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

export function renderRuns(mount, { site, id, params }) {
  if (id) {
    const mr = (site.model_runs || []).find((m) => m.id === id);
    if (mr) return modelDetail(mount, mr);
    return renderHarnessDetail(mount, site, id, params);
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
