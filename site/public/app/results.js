// results.js — #/results: the global, cohort-isolated benchmark explorer.
// Runs, Method, run details, and evidence routes keep their existing implementations.

import { renderBenchmarkExplorer } from "./benchmark.js";
import { renderContextDepthSpeed } from "./speed.js";

export function renderResults(mount, { site, params = {} }) {
  renderBenchmarkExplorer(mount, { site, params });
  renderContextDepthSpeed(mount, { site });
}
