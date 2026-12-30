import test from "node:test";
import assert from "node:assert/strict";

import {
  filterRuns,
  normalizeFilterType,
  runSearchText,
  runTypes,
} from "../public/app/runfilters.js";

const entries = [
  {
    lane: "model",
    run: {
      id: "m-speed",
      model: { slug: "Gamma" },
      dimensions: { dataset: "ctx-sweep", harness: "none" },
      rows: [{ leg: "30pct" }],
    },
  },
  {
    lane: "harness",
    run: {
      id: "Harness-2026",
      model: "Alpha",
      dimensions: { dataset: "SB40", harness: "base" },
      legs: ["claude-code", "qwen-code"],
      harnesses: { "claude-code": {}, "qwen-code": {} },
    },
  },
  {
    lane: "model",
    run: {
      id: "m-task",
      model: { slug: "Beta" },
      dimensions: { dataset: "tb21", harness: "claude-code" },
      agentic: { resolved: 1, n_instances: 2, per_instance: [{ result: "R" }] },
    },
  },
  {
    lane: "model",
    run: {
      id: "m-unsupported",
      model: { slug: "Delta" },
      dimensions: { dataset: "other", harness: "none" },
      agentic: { n_instances: 10, perf: { requests: 2 } },
    },
  },
];

test("types come only from lane and published measurement fields", () => {
  assert.deepEqual(runTypes(entries[0].run, "model"), ["context-depth"]);
  assert.deepEqual(runTypes(entries[1].run, "harness"), ["harness-comparison"]);
  assert.deepEqual(runTypes(entries[2].run, "model"), ["task-success"]);
  assert.deepEqual(runTypes(entries[3].run, "model"), []);
  assert.deepEqual(runTypes({ dimensions: { dataset: "ctx-sweep" } }, "model"), ["context-depth"]);
  assert.deepEqual(runTypes({ agentic: { n_instances: 10 } }, "model"), []);
});

test("a record with both real shapes is available in both honest categories", () => {
  const run = {
    dimensions: { dataset: "ctx-sweep" },
    agentic: { resolved: 0, n_instances: 1 },
  };
  assert.deepEqual(runTypes(run, "model"), ["context-depth", "task-success"]);
});

test("search covers model, id, dataset, harness, and harness legs case-insensitively", () => {
  assert.match(runSearchText(entries[1].run, "harness"), /claude-code/);
  assert.match(runSearchText(entries[1].run, "harness"), /sb40/);
  assert.equal(filterRuns(entries, { q: "CLAUDE-CODE" }).length, 2);
  assert.deepEqual(filterRuns(entries, { q: "gamma" }).map((entry) => entry.run.id), ["m-speed"]);
  assert.deepEqual(filterRuns(entries, { q: "HARNESS-2026" }).map((entry) => entry.run.id), ["Harness-2026"]);
  assert.deepEqual(filterRuns(entries, { q: "not-present" }), []);
});

test("filtering preserves the merged input order and excludes unsupported specific types", () => {
  assert.deepEqual(filterRuns(entries, { type: "all" }), entries);
  assert.deepEqual(filterRuns(entries, { type: "task-success" }).map((entry) => entry.run.id), ["m-task"]);
  assert.deepEqual(filterRuns(entries, { type: "harness-comparison" }).map((entry) => entry.run.id), ["Harness-2026"]);
  assert.deepEqual(filterRuns(entries, { type: "context-depth" }).map((entry) => entry.run.id), ["m-speed"]);
  assert.deepEqual(filterRuns(entries, { type: "task-success", q: "beta" }).map((entry) => entry.run.id), ["m-task"]);
  assert.deepEqual(filterRuns(entries, { type: "context-depth", q: "beta" }), []);
});

test("unknown type values fall back to all without changing query handling", () => {
  assert.equal(normalizeFilterType("bogus"), "all");
  assert.deepEqual(filterRuns(entries, { type: "bogus", q: "beta" }).map((entry) => entry.run.id), ["m-task"]);
});
