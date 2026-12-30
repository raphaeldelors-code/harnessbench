// benchmarktypes.js — Results benchmark-type navigation and data-derived global counts.
// Cohort ids and aliases remain resolved by benchmark.js; this module owns only types.

import { node, fmtInt, summaryChildren } from "./ui.js";
import { isSpeedRun } from "./throughput.js";

export const BENCHMARK_TYPES = [
  { id: "all", emoji: "🗂️", label: "All benchmarks" },
  { id: "harness-comparison", emoji: "🧪", label: "Harness comparison", cohortKind: "harness" },
  { id: "task-success", emoji: "🧠", label: "Task success", cohortKind: "model" },
  { id: "context-depth", emoji: "⚡", label: "Context depth" },
];

/** Unknown values stay unknown so existing cohort/error routes retain their behavior. */
export function benchmarkType(bench) {
  if (bench == null || bench === "" || bench === "all") return BENCHMARK_TYPES[0];
  const value = String(bench);
  return BENCHMARK_TYPES.find((type) => type.id === value) || null;
}

/** A type view selects only its own cohort kind; context depth is speed-only. */
export function filterCohortsByType(cohorts, typeOrBench) {
  const list = Array.isArray(cohorts) ? cohorts : [];
  const type = typeOrBench && typeof typeOrBench === "object" ? typeOrBench : benchmarkType(typeOrBench);
  if (!type || type.id === "all") return list;
  if (type.id === "context-depth") return [];
  return list.filter((cohort) => cohort.kind === type.cohortKind);
}

/** Only the new harness/task type routes suppress the existing speed section. */
export function shouldRenderSpeed(bench) {
  const type = benchmarkType(bench);
  return !type || type.id === "all" || type.id === "context-depth";
}

function modelName(value) {
  if (typeof value === "string") return value;
  return value?.slug || value?.name || null;
}

function addModelKey(keys, value) {
  const key = modelName(value);
  if (key != null && key !== "") keys.add(String(key));
}

/** Count published models, comparable groups, and exactly the runs speed.js renders. */
export function deriveGlobalSummary(site = {}) {
  const models = Array.isArray(site?.models) ? site.models : [];
  const modelRuns = Array.isArray(site?.model_runs) ? site.model_runs : [];
  const runs = [
    ...(Array.isArray(site?.runs) ? site.runs : []),
    ...modelRuns,
  ];
  const modelKeys = new Set();
  models.forEach((model) => addModelKey(modelKeys, model));
  runs.forEach((run) => {
    const key = modelName(run?.model) || modelName(run?.dimensions?.model);
    addModelKey(modelKeys, key);
  });
  // The generated models field is normally authoritative; the fallback also supports
  // minimal published snapshots that contain model_runs but no model summaries.
  const modelCount = modelKeys.size || models.length;
  return {
    modelCount,
    comparableGroupCount: (Array.isArray(site?.cohorts) ? site.cohorts : []).length,
    contextDepthRunCount: modelRuns.filter(isSpeedRun).length,
  };
}

export function countLabel(count, singular, plural = `${singular}s`) {
  return `${fmtInt(count)} ${count === 1 ? singular : plural}`;
}

export function globalSummaryText(site) {
  const counts = deriveGlobalSummary(site);
  return `Global: ${countLabel(counts.modelCount, "model")} · ${countLabel(
    counts.comparableGroupCount,
    "comparable group",
  )} · ${countLabel(counts.contextDepthRunCount, "context-depth run")}`;
}

function breakable(value) {
  const fragment = document.createDocumentFragment();
  for (const part of String(value).split(/([:=])/)) {
    if (!part) continue;
    fragment.append(document.createTextNode(part));
    if (part === ":" || part === "=") fragment.append(document.createElement("wbr"));
  }
  return fragment;
}

function indexLink(href, emoji, label, active) {
  return node("a", {
    className: "benchmark-index__link",
    href,
    "aria-current": active ? "page" : null,
  }, [node("span", { text: emoji, "aria-hidden": "true" }), node("span", {}, [breakable(label)])]);
}

function indexTitle(text) {
  return node("h2", { className: "benchmark-index__title", text });
}

/** Four router-compatible type links; no additional top-level route is needed. */
export function renderBenchmarkTypeIndex(bench) {
  const active = benchmarkType(bench);
  return node("nav", { className: "benchmark-index benchmark-type-index", "aria-label": "Benchmark type index" }, [
    indexTitle("Benchmark type"),
    ...BENCHMARK_TYPES.map((type) => indexLink(
      `#/results?bench=${encodeURIComponent(type.id)}`,
      type.emoji,
      type.label,
      active?.id === type.id,
    )),
  ]);
}

export function cohortEmoji(cohort) {
  return cohort.kind === "harness" ? "🧪" : cohort.kind === "model" ? "🤖" : "📊";
}

/** Preserve the existing cohort-id/alias navigation alongside the type index. */
export function renderCohortIndex(cohorts, resolution) {
  const list = Array.isArray(cohorts) ? cohorts : [];
  return node("nav", { className: "benchmark-index benchmark-cohort-index", "aria-label": "Benchmark index" }, [
    indexTitle("Cohorts"),
    indexLink("#/results?bench=all", "🗂️", "All benchmarks", resolution.status === "all"),
    ...list.map((cohort) => indexLink(
      `#/results?bench=${encodeURIComponent(cohort.indexValue)}`,
      cohortEmoji(cohort),
      cohort.indexLabel,
      resolution.status === "selected" && !resolution.type && resolution.cohorts[0]?.id === cohort.id,
    )),
  ]);
}

export function renderGlobalSummary(site) {
  const counts = deriveGlobalSummary(site);
  return node("p", {
    className: "benchmark-global-summary",
    "data-model-count": counts.modelCount,
    "data-comparable-group-count": counts.comparableGroupCount,
    "data-context-depth-run-count": counts.contextDepthRunCount,
  }, summaryChildren(globalSummaryText(site)));
}
