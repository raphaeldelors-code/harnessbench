// overview.js — the diagram page: what this rig has measured, at a glance.
//
// Headline stats first, then the two diagrams: the coverage matrix ("what do we know, where
// are the gaps" — the page's whole job) and the rig timeline (the rig evolves slowly). The
// header's lane filter scopes everything on screen; the URL hash is the only state.

import { node, siteData } from "./main.js";
import { LANE_HUE, coverage, entries, renderMatrix, renderTimeline } from "./matrix.js";

function stat(value, label, note) {
  return node("div", { className: "stat" }, [
    node("b", { text: value }),
    node("span", { text: label }),
    note ? node("small", { text: note }) : null,
  ]);
}

/** A legend swatch matching a timeline mark: square, circle or diamond, in the mark's colour. */
function swatch(color, shape, text) {
  const round = shape === "circle" ? "border-radius:50%;" : shape === "diamond" ? "transform:rotate(45deg);" : "";
  return node("span", {}, [node("i", { style: `background:${color};${round}` }), text]);
}

function laneOf(state) {
  return state.params.kind === "harness" || state.params.kind === "model" ? state.params.kind : "all";
}

export function render(state) {
  const site = siteData();
  const mount = document.getElementById("overviewMount");
  if (!site || !mount) return;
  const kind = laneOf(state);
  const runs = kind === "model" ? [] : site.runs || [];
  const modelRuns = kind === "harness" ? [] : site.model_runs || [];
  const list = entries(runs, modelRuns);
  mount.replaceChildren();

  if (!list.length) {
    mount.append(
      node("div", { className: "empty" }, [
        node("p", { className: "empty__title", text: "Nothing measured in this lane" }),
        node("p", {
          text:
            "No runs match the current lane filter. Switch lanes in the header, or produce a run " +
            "with `hb profile run` on the rig.",
        }),
      ]),
    );
    return;
  }

  const cov = coverage(list);
  const totalRuns = runs.length + modelRuns.length;
  const legacy = [...runs, ...modelRuns].filter((r) => r.standard !== "v2").length;
  const graded =
    kind === "model"
      ? modelRuns.reduce((n, r) => n + (r.n_rows || 0), 0)
      : runs.reduce((n, r) => n + (r.n_instances || 0), 0);
  const harnesses = new Set(list.filter((e) => e.harness !== "none").map((e) => e.harness));
  const models = new Set(list.map((e) => e.model));
  const newest = list.reduce((acc, e) => (e.date > acc ? e.date : acc), "");
  const speedOnly = list.some((e) => e.harness === "none");

  mount.append(
    node("div", { className: "grid" }, [
      stat(String(totalRuns), "runs measured", `${runs.length} harness-lane · ${modelRuns.length} model-lane`),
      stat(
        String(graded),
        kind === "model" ? "serving rows measured" : "graded task-runs",
        legacy ? `${legacy} of ${totalRuns} runs predate the standard` : "every run is on the current standard",
      ),
      stat(
        String(harnesses.size),
        "harnesses measured",
        speedOnly ? "plus speed-only rounds run through no harness" : "every run went through a harness",
      ),
      stat(String(models.size), "models measured", `newest run ${newest}`),
    ]),
  );

  const matrixBox = node("div", { className: "matrix" });
  renderMatrix(matrixBox, list);
  mount.append(
    node("section", { className: "card" }, [
      node("div", { className: "card__head" }, [
        node("h2", { className: "chart__title", text: "Coverage matrix" }),
        node("span", {
          className: "card__note",
          text:
            `${cov.cells.size} of ${cov.rows.length * cov.cols.length} harness×model pairs measured — ` +
            "click a cell to open its runs",
        }),
      ]),
      matrixBox,
    ]),
  );

  const gens = [...(site.generations || [])].sort((a, b) => a.generation - b.generation);
  const timelineBox = node("div", { className: "matrix" });
  renderTimeline(timelineBox, site, kind);
  mount.append(
    node("section", { className: "card" }, [
      node("div", { className: "card__head" }, [
        node("h2", { className: "chart__title", text: "Rig timeline" }),
        node("span", {
          className: "card__note",
          text: `${gens.length} generation${gens.length === 1 ? "" : "s"} recorded — runs across generations are not comparable`,
        }),
      ]),
      timelineBox,
      node("div", { className: "legend" }, [
        swatch(LANE_HUE.harness, "square", "harness-lane runs"),
        swatch(LANE_HUE.model, "circle", "model-lane runs"),
        swatch("var(--ink-2)", "diamond", "config fingerprint change"),
      ]),
    ]),
  );
}
