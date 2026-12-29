# 0003 — Site v5: global benchmark explorer

## Problem

The deployed Results view is a harness-only ledger. The Runs view is a dense archive, and context-depth speed is only reachable from individual run details. The site therefore does not answer “which benchmark, which systems, and what does the evidence say?” at a glance.

## Direction

Keep the three existing top-level routes (`Results`, `Runs`, `Method`) and the Field ledger visual language. Make Results a global, grouped benchmark explorer:

- Benchmark types are explicit: task success, harness comparison, and context-depth speed.
- Each comparable set has its own leaderboard with system, dataset, resolved `x/N = %`, Wilson interval, efficiency, date, and an evidence/run link.
- Never mix harness-lane and model-lane measurements, different datasets, or different serving fingerprints into one ranking or chart.
- When Wilson intervals overlap, label the ordering “indicative” and do not claim a definitive rank. No medal or “best” badge without a defensible comparison.
- Summary charts use direct labels and exact values in an adjacent table. Context-depth charts are separate small multiples, one run/configuration per chart, with prefill and decode available separately.
- Run details remain the deep dive for per-instance verdicts, raw files, and complete metric definitions. The archive remains available from Runs.

## Implementation phases

1. Add a derived, schema-validated leaderboard projection if needed; do not hand-edit or commit generated `site/public/data/site.json`.
2. Refactor Results into the grouped explorer and add focused chart/table modules. Keep source modules at or below 400 lines.
3. Add archive filtering/search and a compact benchmark-type index without removing any existing run detail or evidence route.
4. Add smoke coverage for the new routes, labels, counts, empty states, and chart data; run the real build/validation/browser gates.
5. Commit one logical change per feature. Do not push, merge, or deploy during implementation.

## Verification

The implementation branch must pass the repository's lint, data validation, build, and smoke/browser checks. A separate fresh OpenCode session will review the finished diff after the implementation session ends; this plan is not that review.
