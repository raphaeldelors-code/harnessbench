// methodcontent.js — plain-language additions to the existing Method accordions.

import { node, kv } from "./ui.js";

/** The archive's three recognizable benchmark types, without adding another card. */
export function benchmarkTypeDefinitions() {
  return node("div", { className: "method-types" }, [
    node("p", { text: "Benchmark types" }),
    kv([
      ["🧪 Harness comparison", "Same tasks and serving setup; compare harnesses or legs."],
      ["🧠 Task success", "Officially resolved tasks, shown as x/N and %."],
      ["⚡ Context depth (speed only)", "Prefill/decode tok/s at each context depth; not task success."],
    ]),
  ]);
}

/** Keep quality, dataset, serving, and speed comparisons in their own lanes. */
export function comparabilityDefinition() {
  return node("p", {
    text: "Runs in incompatible lanes, datasets, or serving fingerprints are never ranked together. Speed curves are not cross-config rankings; each speed curve belongs to one run/configuration.",
  });
}
