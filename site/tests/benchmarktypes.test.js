import test from "node:test";
import assert from "node:assert/strict";

import {
  benchmarkType,
  deriveGlobalSummary,
  filterCohortsByType,
  globalSummaryText,
  shouldRenderSpeed,
} from "../public/app/benchmarktypes.js";

const cohorts = [
  { id: "harness-id", kind: "harness", alias: "sb6-sample" },
  { id: "model-id", kind: "model", alias: "sb40" },
  { id: "other-model-id", kind: "model", alias: "tb21-code-debug" },
];

test("benchmark type routes select only their own cohort kind", () => {
  assert.equal(benchmarkType("harness-comparison").cohortKind, "harness");
  assert.equal(benchmarkType("task-success").cohortKind, "model");
  assert.equal(benchmarkType("context-depth").id, "context-depth");
  assert.equal(benchmarkType("not-a-type"), null);
  assert.deepEqual(filterCohortsByType(cohorts, "harness-comparison").map((cohort) => cohort.id), ["harness-id"]);
  assert.deepEqual(filterCohortsByType(cohorts, "task-success").map((cohort) => cohort.id), ["model-id", "other-model-id"]);
  assert.deepEqual(filterCohortsByType(cohorts, "context-depth"), []);
  assert.deepEqual(filterCohortsByType(cohorts, "all"), cohorts);
});

test("only harness and task type routes suppress the existing speed section", () => {
  assert.equal(shouldRenderSpeed("harness-comparison"), false);
  assert.equal(shouldRenderSpeed("task-success"), false);
  assert.equal(shouldRenderSpeed("context-depth"), true);
  assert.equal(shouldRenderSpeed("all"), true);
  assert.equal(shouldRenderSpeed(undefined), true);
  assert.equal(shouldRenderSpeed("sb40"), true);
  assert.equal(shouldRenderSpeed("unknown-cohort"), true);
});

test("global counts use published models, cohorts, and isSpeedRun context-depth runs", () => {
  const site = {
    models: [{ slug: "alpha" }, { slug: "beta" }],
    cohorts: [{ id: "one" }, { id: "two" }],
    model_runs: [
      { id: "speed-1", model: { slug: "alpha" }, dimensions: { dataset: "ctx-sweep" } },
      { id: "speed-2", model: { slug: "beta" }, dimensions: { dataset: "ctx-sweep" }, rows: null },
      { id: "speed-3", model: { slug: "alpha" }, dimensions: { dataset: "ctx-sweep" } },
      { id: "task", model: { slug: "alpha" }, dimensions: { dataset: "tb21" } },
    ],
  };
  assert.deepEqual(deriveGlobalSummary(site), {
    modelCount: 2,
    comparableGroupCount: 2,
    contextDepthRunCount: 3,
  });
  assert.equal(globalSummaryText(site), "Global: 2 models · 2 comparable groups · 3 context-depth runs");
});

test("global summary uses correct singular and plural labels", () => {
  const one = {
    models: [{ slug: "solo" }],
    cohorts: [{ id: "only" }],
    model_runs: [{ model: { slug: "solo" }, dimensions: { dataset: "ctx-sweep" } }],
  };
  assert.equal(globalSummaryText(one), "Global: 1 model · 1 comparable group · 1 context-depth run");
  assert.equal(globalSummaryText({}), "Global: 0 models · 0 comparable groups · 0 context-depth runs");
});

test("model count has a unique model_run fallback when summaries are absent", () => {
  const site = {
    model_runs: [
      { model: { slug: "alpha" }, dimensions: { dataset: "ctx-sweep" } },
      { model: { slug: "alpha" }, dimensions: { dataset: "ctx-sweep" } },
      { model: { slug: "beta" }, dimensions: { dataset: "tb21" } },
    ],
  };
  assert.equal(deriveGlobalSummary(site).modelCount, 2);
});

test("model count includes models represented only in harness runs", () => {
  const site = {
    runs: [{ model: { slug: "harness-model" } }],
    model_runs: [{ model: { slug: "model-run" } }],
  };
  assert.equal(deriveGlobalSummary(site).modelCount, 2);
});
