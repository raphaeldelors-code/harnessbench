# Design rules — compiled from the leading public benchmark references

Research date: 2026-12-04. Sources studied (all public, accessed 2026-12-04):

| Ref | What it is | What we take from it |
|---|---|---|
| SWE-bench official (swebench.com + swe-bench.github.io) | The reference leaderboard for coding-agent benchmarks | One ranked table as the spine; row = model × agent pair; version-specific tabs; compare-by-checkbox; medals/🆕/✅ badges; 2-decimal % |
| Terminal-Bench 4.x / Snorkel leaderboard | Agent benchmark with harness separation | Columns Rank/Model/Effort/Agent/Rate±CI/Date/Tokens/Cost; model≠harness separation is THE lesson; 95% CI shown; version timeline with task counts |
| Artificial Analysis | Independent LLM analysis platform | Quality / speed / cost measured as three INDEPENDENT axes, never merged into one number; full methodology published (weights, temperature, retries); composite is "a starting filter, not the final word" |
| LMArena | Human-preference arena | Category leaderboards; raw vs style-controlled dual views; confidence margins; "ratings comparable only within a snapshot" |
| steel-dev leaderboard hub (CONTRIBUTING.md) | Source-linked benchmark hub curation rules | Every page answers 7 questions; concrete per-row caveats (`notesShort`), never generic disclaimers; evidence hierarchy; competition ranking (1,2,3,3,5); "exact numbers in cells are published evidence — never estimate a score from a bar" |
| TechnoLynx decision-grade analysis | Meta-analysis of benchmark validity (MLPerf, SPEC, NIST AI 800-2, BetterBench) | Results carry the VERSION that produced them; optimisation bounds stated; "an honest benchmark says where its constraint sits instead of claiming to have removed it"; workload must resemble the decision |
| ClawBench "how to read an agent leaderboard" | Practitioner guide | Distinguish total / submitted / completed / resolved counts — a bare % conceals infra failures; every row is an agent-model SYSTEM |
| Epoch AI Benchmarking Hub | Systematic independent evals | Coverage over time (trends), open data, process transparency; visuals stay simple while the pipeline underneath is rigorous |
| Shneiderman "The Eyes Have It" + modern dashboard UX (UXPin, DesignPath) | Visualization design canon | Overview first → zoom & filter → details-on-demand; 5–7 summary chunks (working memory); bars > pies; direct labels; numbers WITH context ("412, up 8%"); drill-down with a clear way back; remove chrome (gridlines, gradients, 3D) |

## The rules

### A. Structure & navigation
1. **Overview first, zoom & filter, then details-on-demand.** Landing answers "what do we know?" in 5–7 chunks. One click → run detail. Always a visible way back.
2. **At most 3 top-level views**, named in plain words. No view whose name is internal jargon (no "cohorts", no "axes", no "rig timeline" on the landing).
3. **One question per page.** The headline (big number + one sentence) answers it before any table or chart.
4. **Progressive disclosure.** Summary cards expand on demand; per-instance tables and raw files are two clicks deep, never on the landing.

### B. The leaderboard is the spine
5. **A row is a complete system: harness + model + dataset** (+ engine/quant where relevant). Never a bare model name — the same model moves ~10 points with a different harness (Terminal-Bench's central lesson).
6. **Columns:** Rank · System · Dataset · Resolved (x/N **and** %) · Efficiency (resolved/GPU-h) · Tokens · Date. Competition ranking for ties: 1,2,3,3,5.
7. **Counts always paired with percentages** ("6/10 = 60%"). A bare % hides missing submissions and infra failures (ClawBench).
8. **Badges, recognizable symbols only:** 🥇🥈🥉 top-3, 🆕 recent, ✅ official grader, ⚠️ caveat. No arcane glyphs.
9. **Exact numbers in cells are the evidence.** Charts illustrate; they are never the source of a number.
10. **Every row links to its run card**, which links to the raw files (results.json, preds, logs). Source-linked, not asserted.

### C. Comparability & honesty
11. **Never mix incompatible runs in one table or chart:** dataset version, harness version, rig generation, engine/quant each scope what may be compared (TechnoLynx/SPEC/NIST). Print the version on every result.
12. **Say when two rows are comparable, and why** (same instance-set hash); when they are not, say which dimension blocks it. Concrete, per-pair — not a generic disclaimer.
13. **Caveats live next to the number they qualify**, one sentence, concrete: "wall includes model-swap stalls", "self-run on our rig", "n=10, indicative not leaderboard-grade".
14. **Small n is labelled.** Show a confidence interval (Wilson) whenever n ≤ 40; overlapping CIs ⇒ no rank claim between those rows.
15. **Empty states are honest and useful:** "no runs yet" + what would appear + the exact command to create the first run. Never placeholder data, never invented cohorts.
16. **Quality / speed / cost stay separate axes** (Artificial Analysis). No single composite "score" that hides which axis a model is weak on.

### D. Numbers with context
17. **Every headline number carries context:** delta vs the previous run of the same system ("+1 task vs 2026-11-19"), or the baseline it is measured against.
18. **Metric definitions are visible where the metric is used** (tooltip or footnote): wall_s = sum of per-instance windows, not elapsed time; resolved/GPU-h = resolved ÷ wall hours.
19. **Bars over pies; direct labels on bars; minimal chrome.** No heavy gridlines, gradients, 3D, or decorative icons.
20. **One color per model everywhere.** Status vocabulary stays: resolved=green, partial/empty=amber, unresolved=red, timeout=purple.

### E. Language
21. **Plain words first:** "Tasks solved 6/10" beats "resolved rate on the Verified split (indicative)". Any retained jargon gets a one-tap "what's this?" explanation.
22. **A run card answers exactly 7 questions** (steel-dev): What ran? Why does it matter? What is the metric? What setup produced it? What are the caveats? Which version? Where is the evidence?
23. **No marketing language, no "SOTA" without a number**, no capability claims without a linked artifact.

### F. Mobile & performance
24. **Phone-first:** single column; tables become stacked cards under ~600px; no horizontal scroll anywhere; tap targets ≥ 40px.
25. **One fetch** (site.json), static hosting, first paint < 1s on 4G; semantic HTML, AA contrast, keyboard-navigable, deep-linkable via URL hash.

### G. Maintenance
26. **One generated data file** (site.json) built from runs/ + data/ by `hb build`; generated files are never hand-edited.
27. **Source files ≤ 400 lines**, one module per view; UI state lives in the URL hash so every view is shareable.
28. **Every published number traces to a file** under `runs/<id>/data/`. If it can't trace, it doesn't get published.

## What this site deliberately does NOT do
- No coverage matrix, no cohort/axis pickers, no controlled-diff panels on the landing — those were the "impossible to understand" failure mode. Comparability is expressed as badges + per-pair notes, not as a navigation model.
- No composite index score. Three axes (quality, speed, cost) stay separate.
- No cross-dataset or cross-rig comparisons in one chart, ever.
- No data at launch: the site ships empty, with honest empty states, until the first real bench run lands.
