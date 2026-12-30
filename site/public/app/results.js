// results.js — #/results: the global, cohort-isolated benchmark explorer.
// Runs, Method, run details, and evidence routes keep their existing implementations.

import { renderBenchmarkExplorer } from "./benchmark.js";
import { renderContextDepthSpeed } from "./speed.js";
import { shouldRenderSpeed } from "./benchmarktypes.js";

export function renderResults(mount, { site, params = {} }) {
  renderBenchmarkExplorer(mount, { site, params });
  if (shouldRenderSpeed(params.bench)) renderContextDepthSpeed(mount, { site });
}
