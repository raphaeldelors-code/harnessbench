// runfilters.js — pure archive classification and search for the Runs receipt list.
// The view owns sorting and DOM rendering; this module only reads published fields.

import { isAgentic } from "./runmodels.js";
import { isSpeedRun } from "./throughput.js";

export const FILTER_TYPES = ["all", "task-success", "harness-comparison", "context-depth"];

export const normalizeFilterType = (type) =>
  FILTER_TYPES.includes(type) ? type : "all";

/**
 * A run can have more than one real measurement shape. Unsupported model records
 * remain searchable in All, but are never assigned to a specific benchmark type.
 */
export function runTypes(run, lane) {
  if (lane === "harness") return ["harness-comparison"];
  if (lane !== "model") return [];
  const types = [];
  if (isSpeedRun(run)) types.push("context-depth");
  if (isAgentic(run)) types.push("task-success");
  return types;
}

const searchValues = (run) => {
  const values = [];
  const add = (value) => {
    if (value == null) return;
    if (Array.isArray(value)) {
      value.forEach(add);
      return;
    }
    if (typeof value === "object") {
      for (const key of ["slug", "name", "family", "quant"]) add(value[key]);
      return;
    }
    values.push(String(value));
  };
  add(run?.id);
  add(run?.model);
  add(run?.dimensions?.model);
  add(run?.dimensions?.dataset);
  add(run?.dataset?.name);
  add(run?.dimensions?.harness);
  add(run?.harness);
  add(run?.legs);
  if (run?.harnesses && typeof run.harnesses === "object") {
    values.push(...Object.keys(run.harnesses));
  }
  return values.join(" ").toLowerCase();
};

/** Search only identifying fields, never notes or unrelated telemetry. */
export const runSearchText = (run, lane) => searchValues(run, lane);

/** Filter already merged entries without re-sorting them. */
export function filterRuns(entries, { type = "all", q = "" } = {}) {
  const selected = normalizeFilterType(type);
  const query = String(q ?? "").trim().toLowerCase();
  return (Array.isArray(entries) ? entries : []).filter((entry) => {
    const run = entry?.run;
    const lane = entry?.lane;
    const typeMatch = selected === "all" || runTypes(run, lane).includes(selected);
    return typeMatch && (!query || runSearchText(run, lane).includes(query));
  });
}

const asArray = (value) => (Array.isArray(value) ? value : []);
const memberRun = (member) => (typeof member === "string" ? member : member?.run || "");

/**
 * Keep generated provenance indexes aligned with the receipt list. Filtered counts
 * describe this view, never a second, hidden set of runs.
 */
export function filterLaneIndexSite(site, visibleEntries) {
  const visibleIds = new Set(
    asArray(visibleEntries).map((entry) => entry?.run?.id).filter(Boolean),
  );
  const models = asArray(site?.models).flatMap((model) => {
    const verdicts = asArray(model?.verdicts).filter((verdict) => visibleIds.has(verdict?.id));
    if (!verdicts.length) return [];
    return [{
      ...model,
      verdicts,
      n_runs: verdicts.length,
      agentic_runs: verdicts.filter((verdict) => verdict?.agentic).length,
    }];
  });
  const cohorts = asArray(site?.cohorts).flatMap((cohort) => {
    const published = asArray(cohort?.members);
    const source = published.length
      ? published
      : asArray(cohort?.runs).map((run) => ({ run }));
    const members = source.filter((member) => visibleIds.has(memberRun(member)));
    if (!members.length) return [];
    return [{
      ...cohort,
      members,
      runs: asArray(cohort?.runs).filter((run) => visibleIds.has(run)),
    }];
  });
  return {
    ...site,
    models,
    cohorts,
    uncohorted: asArray(site?.uncohorted).filter((entry) => visibleIds.has(entry?.id)),
    runs: asArray(site?.runs).filter((run) => visibleIds.has(run?.id)),
    model_runs: asArray(site?.model_runs).filter((run) => visibleIds.has(run?.id)),
  };
}
