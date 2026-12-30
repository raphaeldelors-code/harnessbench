// laneindex.js — static Runs indexes for the remaining generated lane shapes.
// These are provenance indexes, not a leaderboard, coverage matrix, or picker.

import { node, card, emptyState, fmtInt, kv, NOT_RECORDED } from "./ui.js";
import { isAgentic } from "./runmodels.js";
import { isSpeedRun } from "./throughput.js";
import { filterLaneIndexSite } from "./runfilters.js";

const asArray = (value) => (Array.isArray(value) ? value : []);
const dimensionsText = (value) => {
  const entries = Object.entries(value && typeof value === "object" ? value : {});
  return entries.length
    ? entries
        .map(([key, item]) => `${key}=${item == null || item === "" ? NOT_RECORDED : String(item)}`)
        .join(", ")
    : NOT_RECORDED;
};
const integer = (value) => (value == null ? NOT_RECORDED : fmtInt(value));

function laneEmpty(id, sentence) {
  const el = emptyState("📭", sentence, { text: "Read how to add a run", href: "#/method" });
  el.id = id;
  return el;
}

function roundLinks(verdicts) {
  if (!verdicts.length) return node("p", { text: "No round verdicts were recorded." });
  return node(
    "ul",
    { className: "round-links" },
    verdicts.map((verdict) => {
      const id = verdict?.id || "";
      const legs = asArray(verdict?.legs).join(", ") || NOT_RECORDED;
      const agentic = verdict?.agentic == null ? NOT_RECORDED : verdict.agentic ? "agentic" : "not agentic";
      return node("li", { "data-round-id": id }, [
        id ? node("code", { text: id }) : NOT_RECORDED,
        node("span", { className: "lane-index__meta", text: ` ${verdict?.date || NOT_RECORDED}; verdict ${verdict?.verdict || NOT_RECORDED}; legs ${legs}; ${agentic}` }),
        id
          ? node("a", {
              className: "btn target-link",
              href: `#/runs/${encodeURIComponent(id)}`,
              text: "Open run detail",
            })
          : null,
      ]);
    }),
  );
}

function roundIndex(models, filtered = false) {
  const summaries = asArray(models).filter((model) => model && typeof model === "object");
  const body = summaries.length
    ? node("div", { className: "lane-index" }, [
        node("p", {
          className: "comparability-note",
          text: filtered
            ? "Filtered to the visible Runs receipts; counts reflect this view."
            : "A labeled index of generated model summaries and their rounds; it is not a ranking.",
        }),
        node(
          "ul",
          { className: "round-index" },
          summaries.map((model) =>
            node("li", { "data-model-summary": model.slug || "" }, [
              node("strong", { text: model.slug || NOT_RECORDED }),
              node("span", {
                className: "lane-index__meta",
                text: ` — ${integer(model.n_runs)} rounds; ${fmtInt(asArray(model.verdicts).length)} verdict records`,
              }),
              kv([
                ["quant", model.quant],
                ["family", model.family],
                ["engine", model.engine],
                ["agentic rounds", integer(model.agentic_runs)],
              ]),
              roundLinks(asArray(model.verdicts)),
            ]),
          ),
        ),
      ])
    : laneEmpty(
        "round-index-empty",
        filtered ? "No model summaries match these filters." : "No model summaries were recorded in this build.",
      );
  return card("Round index", `${summaries.length} model summaries`, body);
}

function cohortMembers(cohort) {
  const published = asArray(cohort.members);
  const members = published.length
    ? published
    : asArray(cohort.runs).map((run) => ({ run, label: NOT_RECORDED }));
  if (!members.length) return node("p", { text: NOT_RECORDED });
  return node(
    "ul",
    { className: "cohort-members" },
    members.map((member) => {
      const run = typeof member === "string" ? member : member?.run || "";
      const label = typeof member === "object" && member?.label ? member.label : run || NOT_RECORDED;
      return node("li", { "data-member-run": run }, [
        node("span", { text: label }),
        run ? node("code", { text: ` ${run}` }) : null,
        run
          ? node("a", {
              className: "btn target-link",
              href: `#/runs/${encodeURIComponent(run)}`,
              text: "Open run detail",
            })
          : null,
      ]);
    }),
  );
}

function cohortNotes(cohorts, filtered = false) {
  const items = asArray(cohorts).filter((cohort) => cohort && typeof cohort === "object");
  if (!items.length)
    return laneEmpty(
      "cohort-empty",
      filtered ? "No comparable sets match these filters." : "No comparable set in this build.",
    );
  return node(
    "ul",
    { className: "cohort-notes" },
    items.map((cohort) =>
      node("li", { "data-cohort-id": cohort.id || "" }, [
        node("strong", {
          text: `${cohort.kind || "run"} cohort — varied ${cohort.axis || NOT_RECORDED}`,
        }),
        node("p", { text: `Held dimensions: ${dimensionsText(cohort.held)}.` }),
        node("h4", { text: "Members" }),
        cohortMembers(cohort),
      ]),
    ),
  );
}

function uncohortedNotes(uncohorted, filtered = false) {
  const items = asArray(uncohorted).filter((entry) => entry && typeof entry === "object");
  if (!items.length)
    return laneEmpty(
      "uncohorted-empty",
      filtered
        ? "No uncohorted runs match these filters."
        : "No comparable set in this build; no uncohorted runs were generated.",
    );
  return node(
    "ul",
    { className: "uncohorted-notes" },
    items.map((entry) =>
      node("li", { "data-uncohorted-id": entry.id || "" }, [
        entry.id ? node("code", { text: entry.id }) : NOT_RECORDED,
        node("p", { text: `No comparable set; dimensions: ${dimensionsText(entry.dimensions)}.` }),
        entry.id
          ? node("a", {
              className: "btn target-link",
              href: `#/runs/${encodeURIComponent(entry.id)}`,
              text: "Open run detail",
            })
          : null,
      ]),
    ),
  );
}

function comparabilityNotes(site, filtered = false) {
  const cohorts = asArray(site.cohorts).filter((cohort) => cohort && typeof cohort === "object");
  const uncohorted = asArray(site.uncohorted).filter((entry) => entry && typeof entry === "object");
  return card(
    "Comparability notes",
    `${cohorts.length} cohorts; ${uncohorted.length} uncohorted runs`,
    node("div", { className: "lane-index" }, [
      node("h3", { text: "Cohorts" }),
      cohortNotes(cohorts, filtered),
      node("h3", { text: "Uncohorted runs" }),
      uncohortedNotes(uncohorted, filtered),
    ]),
  );
}

function measurementLaneStates(site) {
  const states = [];
  if (!asArray(site.runs).length)
    states.push(node("p", { className: "empty__text", "data-lane-empty": "runs", text: "No harness task runs yet — Results will show harness evidence after the first bench." }));
  if (!asArray(site.model_runs).length)
    states.push(node("p", { className: "empty__text", "data-lane-empty": "model_runs", text: "No model task or throughput runs yet — Runs will show model evidence after the first model bench." }));
  if (!asArray(site.model_runs).some(isAgentic))
    states.push(node("p", { className: "empty__text", text: "No agentic outcome block was recorded in this build." }));
  if (!asArray(site.model_runs).some(isSpeedRun))
    states.push(node("p", { className: "empty__text", text: "No fast-perf throughput rounds yet — open Method to learn how to publish one." }));
  return states.length
    ? node("section", { className: "lane-empty-states", "aria-label": "Measurement lane states" }, states)
    : null;
}

/** Render generated lanes, optionally restricted to the visible Runs receipts. */
export function laneIndexes(site, { visibleEntries = null } = {}) {
  site = site || {};
  const filtered = Array.isArray(visibleEntries);
  const view = filtered ? filterLaneIndexSite(site, visibleEntries) : site;
  const round = roundIndex(view.models, filtered);
  round.id = "round-index";
  const notes = comparabilityNotes(view, filtered);
  notes.id = "comparability-notes";
  const scope = filtered
    ? node("p", {
        className: "comparability-note lane-indexes__scope",
        text: `Filtered to ${visibleEntries.length} visible Runs ${visibleEntries.length === 1 ? "receipt" : "receipts"}; indexes contain only matching runs.`,
      })
    : null;
  return node(
    "div",
    { id: "lane-indexes", "data-filtered": filtered ? "true" : null },
    [scope, filtered ? null : measurementLaneStates(site), round, notes],
  );
}
