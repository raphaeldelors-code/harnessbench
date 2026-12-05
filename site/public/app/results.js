// results.js — #/results, the landing: stat band, leaderboard, compare panel.
// Shell commit renders the frame + honest empty states; the spine lands in the
// results commit of this branch.

import { node, noRuns } from "./ui.js";

export function renderResults(mount, { site }) {
  const runs = site.runs || [];
  mount.append(
    node("header", { className: "view-head" }, [
      node("h1", { text: "Results" }),
      node("p", {
        className: "view-sub",
        text: "Every system we have measured — a harness × a model × a dataset — ranked by tasks solved.",
      }),
    ]),
  );
  const band = node("div", { id: "statband", className: "statband" });
  const lb = node("div", { id: "leaderboard", className: "leaderboard" });
  mount.append(band, lb);
  if (!runs.length) {
    band.append(noRuns());
    lb.append(
      noRuns(
        "No runs yet — the leaderboard (rank, system, dataset, resolved x/N = p%, efficiency, tokens, date) appears after the first bench.",
      ),
    );
    return;
  }
  band.append(node("p", { className: "muted", text: `${runs.length} runs in site.json — leaderboard pending.` }));
}