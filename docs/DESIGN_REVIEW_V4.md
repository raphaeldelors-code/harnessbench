# Design review — harnessbench site v4

Date: 2026-12-28
Scope: planning only. This document does not implement the site, change benchmark data, run inference, or contact a remote.

## 0. Recommendation

Choose **Direction 1 — Field ledger**. It keeps the evidence dense enough for a benchmark record, keeps the harness results and complete run archive readable without a dashboard of controls, and gives each run a recognizable “run receipt” rather than another generic card.

The implementation should have three top-level views: **Results**, **Runs**, and **Method**. **Results is harness-lane only.** Runs is the archive for both `site.runs` and `site.model_runs`, newest first, with agentic and ctx-sweep model-detail branches. The old `#/throughput` hash redirects to `#/runs`, never to Results. The current four-view navigation, controlled-diff panel, and detached canvas layout are not worth preserving.

## 1. Measured baseline

### 1.1 Audit method and published data

The audit served `site/public` locally and used Playwright Chromium at **1280×900** and **390×844**. It visited all four landing routes, every published run detail, the newest on-disk run, and an unknown id at both sizes: 50 route/viewport probes. A cache-busting query was used for the initial load. No files in the repository were changed by the audit.

`site/public/data/site.json` is the committed generated snapshot, not a hand-maintained list:

| Measurement | Current value | Source |
|---|---:|---|
| Generated timestamp | `2026-12-27 00:55 UTC` | `site/public/data/site.json` |
| File size | 80,213 bytes | same file |
| Harness runs in `runs` | 1 | same file |
| Model runs in `model_runs` | 18 | same file |
| Agentic/intelligence model runs | 11 | `model_runs[].agentic` |
| Fast-perf/ctx-sweep model runs | 7 | `model_runs[].bench_kind` |
| Model summaries in `models` | 9 | same file; 18 round verdict entries |
| Cohorts in `cohorts` | 3 | 2 harness legs, 4 sb40 models, 7 tb21 models |
| Uncohorted entries in `uncohorted` | 7 | all seven are ctx-sweep rounds |
| Rig generations in `generations` | 1 | `bench-rig-01` |
| Model rows | 39 | 11 `agent_phase` rows + 28 ctx-sweep rows |
| Agentic per-instance records | 300 | 4×40 sb40 records + 7×20 tb21 records |

The real run coverage is therefore not just the one harness run. The published model lane contains 11 agentic rounds and 7 throughput rounds. In v4 these runs belong in the Runs archive and model detail branches; Results remains harness-lane only.

The harness run `2026-12-05-sb6-qwen4-sample` has 6 instances, 2 legs, and 6 per-instance window records for each leg. Its exact published outcomes are:

- `claude-code`: 6/6 resolved = 100%; 0 unresolved; 0 empty.
- `qwen-code`: 4/6 resolved = 66.7%; 1 unresolved; 1 empty.

### 1.2 Rendered DOM inventory

These are rendered counts, not estimates from source:

| Route | Desktop and phone DOM | Canvases | Audit result |
|---|---|---:|---|
| `#/results` | 2 leaderboard rows, 2 scorecards, 2 `.card` elements | 1 | 6/6 and 4/6 rows are present |
| `#/throughput` | 2 `.card` elements | 2 | prefill and decode legends are present |
| `#/runs` | 19 `#runlist .card` elements = 1 harness + 18 model runs | 0 | all published runs have a card |
| `#/method` | 7 `.card` elements | 0 | seven disclosures are present |
| Harness run detail | 3 `.card` elements, 1 `.rband`, 1 canvas | 1 | per-instance content is present |
| Each of 11 agentic model details | 4 `.card` elements, 1 `.rband` | 0 | title, manifest, and per-instance table render |
| Each of 7 fast-perf model details | 3 `.card` elements, 1 `.rband` | 0 | depth table and manifest render |
| Unknown id and omitted on-disk id | 1 not-found `.card`, no `.rband` | 0 | honest “No such run” state renders |

All 19 published detail ids rendered without a captured console or page error at either viewport. The page-level `scrollWidth` equalled the viewport in all 50 probes. That does **not** mean every check passes: `window.__errs` was `undefined` in every probe, not `[]`, and the heatmap has an inner horizontal scroller.

The small-target heuristic found 5 elements on Results, 8 on Throughput, 1 on Runs, and 6 on Method at desktop; at phone it found 4, 8, 1, and 6 respectively. These counts include inline text links, so they are a review queue rather than a claim that every inline link is a primary control. The 18×18 compare inputs are specifically measured in `site/public/app/results.js:357-361`; their label has a 40px minimum in `site/public/style/tokens.css:326-333`, so the final audit must measure the actual clickable label as well as the input.

### 1.3 Canvas inventory and geometry

The audit counted opaque canvas pixels and inspected the drawing bounds at device pixel ratio 1. “Host” is the canvas’s laid-out parent width.

| Canvas | CSS/pixel size, desktop | Host, desktop | Opaque ink | CSS/pixel size, phone | Host, phone | Opaque ink |
|---|---:|---:|---:|---:|---:|---:|
| Results, “Wall time per task” | 320×216 | 914 | 12,016 | 320×216 | 332 | 12,016 |
| Throughput, prefill | 914×230 | 914 | 25,751 | 332×230 | 332 | 10,124 |
| Throughput, decode | 914×230 | 914 | 25,446 | 332×230 | 332 | 9,501 |
| Harness detail, “Wall time per instance” | 320×176 | 914 | 13,237 | 320×176 | 332 | 13,237 |

The two wall charts are nonblank but are drawn at the 320px fallback instead of their desktop host. `charts.js:13-22` chooses `host.clientWidth || 320`; `results.js:170-176` and `runsview.js:493-504` draw before the host is attached to the laid-out view. The throughput charts use the attach-then-draw order in `throughput.js:103-113` and have the correct host width. The rightmost ink in the Results wall chart is x=310, confirming that the narrow drawing is real, not an empty canvas.

The `CANVASES` registry in `tools/smoke.py:41-49` currently knows four prefixes: Results wall time, Throughput prefill, Throughput decode, and run-detail wall time. It does not prove geometry, DOM values, or every model lane shape. v4 removes the legacy top-level Throughput registration and moves any retained prefill/decode canvas checks to Runs model-detail paths.

### 1.4 Source-file budget

Measured with `wc -l` at the review commit:

| File | Lines | Budget finding |
|---|---:|---|
| `site/public/app/results.js` | 396 | four lines below the cap |
| `site/public/app/runsview.js` | 580 | **180 lines over** the 400-line cap |
| `site/public/app/charts.js` | 265 | within cap |
| `site/public/app/hero.js` | 92 | within cap |
| `site/public/app/main.js` | 96 | within cap |
| `site/public/app/method.js` | 184 | within cap |
| `site/public/app/scorecards.js` | 126 | within cap |
| `site/public/app/state.js` | 72 | within cap |
| `site/public/app/throughput.js` | 151 | within cap |
| `site/public/app/ui.js` | 180 | within cap |
| `site/public/style/tokens.css` | 394 | six lines below the cap |
| `site/public/style/redesign.css` | 335 | within cap |
| `site/public/style/views.css` | 232 | within cap |
| `tools/smoke.py` | 398 | two lines below the cap |
| `site/build.py` | 364 | within cap |

The redesign cannot be added by appending to these files. Split the run renderer and smoke helpers first, remove the controlled-diff code, and keep every source file at or below 400 lines.

### 1.5 Findings that must drive the redesign

1. **Four top-level views violate the structure rule.** `index.html:19-23`, `state.js:4`, `main.js:13`, and `tools/smoke.py:34` all register Results, Throughput, Runs, and Method. The design rule allows at most three (`docs/DESIGN_RULES.md:19-24`). v4 keeps Results, Runs, and Method, and redirects `#/throughput` to `#/runs`.
2. **A controlled-diff panel is still implemented.** `results.js:83-126` builds the compare panel, `results.js:356-393` adds compare checkboxes and `cmp` URL state, and `tools/smoke.py:181-199` requires that behavior. This is exactly the interaction the v4 brief excludes. Comparability should be a static, per-row statement derived from the generated dimensions/cohorts, not a picker or side-by-side diff.
3. **Model runs belong in Runs, not Results.** `results.js:35-59` builds rows only from `site.runs`, and `results.js:332-355` renders only that lane. The 11 agentic outcomes are visible in Runs cards/details (`runsview.js:147-251`). The v4 boundary is therefore explicit: Results renders only harness-lane evidence; Runs merges `site.runs` and `site.model_runs` newest first and provides agentic and ctx-sweep detail branches, never a cross-lane leaderboard.
4. **The wall charts have a real geometry bug.** The file references and measurements in §1.3 show the fallback-width bug. A visual rewrite that leaves this in place would preserve a chart that is technically nonblank but not using its available space.
5. **Chart values are not fully available as DOM text.** `charts.js:82-93` and `charts.js:167-184` hide the legend with `aria-hidden="true"`; `charts.js:256-262` draws the final throughput values only on the canvas. Canvas `aria-label` text names a series but does not expose every exact value. Add a DOM legend and a DOM value table/list next to each chart that remains in Results or a Runs model detail, with nulls stated as “Not recorded.”
6. **The phone heatmap needs an inner horizontal scroll.** `results.js:215-239` deliberately keeps the matrix in `.table-wrap`; `tokens.css:195-198` makes that wrapper scrollable. At phone width the heatmap host is 332px while the table is approximately 991px (`scrollWidth=991`), so task columns are hidden until the reader scrolls sideways. The page-level overflow check does not catch this because it excludes `.table-wrap`. Use a stacked per-instance list on phones, or move the matrix into the run detail with a non-scrolling responsive representation.
7. **Some interactive targets need a measured hit-area pass.** The compare inputs, any retained model-detail legend links, method documentation links, and footer `site.json` link (`main.js:29-35`) appear in the small-target audit. Give primary controls and their labels at least 40px hit areas; if an inline text link is intentionally exempt, document and test that exception rather than relying on a small target.
8. **Missing telemetry can disappear instead of being explained.** `runsview.js:225-231` and `ui.js:141-149` omit null key/value entries, while other table cells become an en dash. A missing `agentic.perf` value must say “Not recorded,” never become zero or imply a measurement. This matters for the existing agent-phase rows whose `pp` and `tps` are null.
9. **Generated evidence is underused.** `models`, `cohorts`, `uncohorted`, and harness `mcnemar` are present in `site.json`, but no app module renders them (the Method view uses `generations`). Do not invent a coverage matrix to solve this. Use a small, labeled round index in Runs or static comparability notes in Method where useful, and keep statistical claims limited to fields that actually exist.
10. **The current visual hierarchy overuses cards and decorative numbers.** The rounded card/grid styles are in `tokens.css:159-177`, `redesign.css:155-170`, and `views.css:74-104`; the large percentage and number/label pattern is in `redesign.css:90-97` and `views.css:94-104`. Replace it with left-aligned evidence rows and complete phrases such as “6/6 = 100% resolved,” with units and caveats attached.
11. **The generated snapshot is stale relative to raw evidence.** `runs/m-2026-12-28-harbor-tb21-strata_deepseek41_iq1_s/run.json` and `data/model_results.json` exist at HEAD, but that id is absent from the committed `site.json`; its route renders “No such run.” The raw manifest records n=20, resolved=11, unresolved=9, empty=0, `gpu_hours=12.28`, and `resolved_per_gpu_h=0.9`. Those are raw-manifest facts, **not** values in the current published baseline. Verify through `site/build.py:293-356` with local `python3 -m bench build` and `python3 tools/validate_data.py`: confirm the raw DeepSeek run appears in the generated output or report a real build blocker, then restore `site/public/data/site.json` to HEAD. Do not commit or hand-edit the generated file; CI must generate the live snapshot.
12. **Provenance chrome adds noise.** Separator-heavy fine print and arrow-prefixed backlinks appear in `runsview.js:85, 140-143, 250, 519` and `results.js:294-315`. The v4 layout should use short labeled provenance lines and plain “Back to runs” links, with no decorative meta strip.

## 2. Visual directions

### Shared palette and typography

Use six core palette values. Tints may be made only with transparency of Ink or Paper; there are no gradients. Semantic status remains text plus a recognizable symbol, never color alone.

| Name | Hex | Use |
|---|---|---|
| Paper | `#F7F5EF` | page and quiet surfaces |
| Ink | `#172027` | text, rules, links, and identifiers |
| Resolved | `#237A57` | resolved status accent |
| Caveat | `#A15C00` | partial, empty, small-sample, and cap warnings |
| Unresolved | `#A13D3D` | unresolved status accent |
| Timeout | `#6B4F9B` | timeout status accent |

Use a serif display face stack (`"Iowan Old Style", "Palatino Linotype", Georgia, serif`) for headlines, a system sans stack for body copy, and a monospace stack for run ids and exact identifiers. Headlines are left aligned, prose is limited to about 72 characters, and body text is 16px with 1.55 line height. Exact metrics stay in normal reading size with their denominator and unit; there is no decorative giant-number/small-label treatment.

### Direction 1 — Field ledger (recommended)

A warm paper page, serif headlines, monospace run ids, and a narrow left rule create the feel of a laboratory record. Full-width ledger rows replace the floating card grid. The single memorable element is the **run receipt**: a date/id line, a status symbol, and a left border that continues into the exact result. It appears once per run, not as a decorative pattern everywhere.

```text
Results
What did we measure?

Harness task results
✅ claude-code × qwen4-35b-a3b-iq4xs
  6/6 = 100% resolved
  sb6-sample | bench-rig-01 | 2026-12-05
⚠️ qwen-code × qwen4-35b-a3b-iq4xs
  4/6 = 66.7% resolved
  1 unresolved, 1 empty

Wall time per task (seconds)
flask-5014    ███████  305 s
requests-1142  ████████ 392 s

⚠️ n=6: indicative sample; read the run detail for the interval.
```

At phone width the receipt becomes a full-width row, the chart labels wrap, and the per-instance evidence becomes a stacked list. There is no horizontal page scroll and no sideways task matrix. Runs is a separate top-level view: it, rather than Results, renders the archive and agentic/ctx-sweep detail branches for `site.model_runs`.

### Direction 2 — Instrument panel

A dark Ink field with Paper text, a sans body face, and a monospace data face makes the charts feel like bench instrumentation. A narrow left index contains only the three plain view names; it becomes a horizontal navigation row on a phone. The memorable element is a **measurement ruler**: a single direct-labeled scale beneath each chart, with the exact value printed at the end of every mark.

```text
Runs / field record

m-2026-12-06-model-round-strata_iq3s
36/40 = 90% resolved
✅ resolved     ❌ unresolved 4

Prefill speed vs. context depth (tok/s)
empty       274.7
30%        2527.3
55%        2725.1
80%        2747.6
[ exact rows in the DOM table ]
```

This direction is visually distinct but less suitable for long provenance notes; use it only if the team wants the charts to dominate.

### Direction 3 — Editorial dossier

A bright paper sheet with strong horizontal rules, sans-serif body copy, and short serif section titles reads like a technical dossier. Two columns are allowed on desktop only when they are evidence and its annotation; they collapse to one column on a phone. The memorable element is a **margin note**: a caveat chip physically attached to the metric it qualifies.

```text
Method / what this measurement can say

What ran?
Harness lane, fixed model, six instances.

What is the metric?
6/6 = 100% resolved. The denominator is the
instance set, not the number of attempts.

⚠️ Small sample
n=6 is indicative. Open the run for the 95% interval.
```

This is the quietest option, but it is less visual than the recommended ledger.

## 3. Content and interaction contract

- Results answers “what did we measure?” first and contains **harness-lane content only**: harness system rows and, when recorded, harness wall-time charts with exact DOM tables or lists beside them. It must not contain agentic, model-task, fast-perf, or ctx-sweep sections.
- Runs is an archive, not a second leaderboard. It lists every published entry from both `site.runs` and `site.model_runs`, newest first, with lane labels and plain links to details and existing raw evidence. Model detail branches must render both agentic and ctx-sweep shapes; a schema-legal unsupported shape gets an explicit state.
- Method retains the seven questions, exact commands, rig history, and comparability explanation. `cohorts` and `uncohorted` may be shown as static notes; there is no cohort picker, axis picker, or coverage matrix.
- Use ✅ for resolved/officially passed, ⚠️ for partial/empty/caveat, ❌ for unresolved, and ⏱️ for timeout, always with a visible text label. Medals are optional and only within a genuinely comparable ranking.
- Every resolved value has its denominator: `x/N = percentage`. Small samples and cap hits get caveat chips next to the number they qualify. Do not rank rows whose intervals overlap or whose dimensions differ.
- Keep quality, speed, and cost separate. Harness resolved percentages and model-lane tok/s never share a chart or a composite score; model-lane speed remains in Runs/model details, not Results.
- Do not restore the coverage matrix, cohort/axis pickers, or controlled-diff panels. Remove the existing compare checkbox/panel rather than hiding it behind another control.
- Use only fields and files already present. A missing measurement is “Not recorded”; an empty harness Results lane or model Runs archive says what would appear and links to Method. Never substitute placeholder rows, zeroes, cohorts, or raw files.

## 4. Lane and empty-state contract

| `site.json` shape | Required rendering | Honest state when data is insufficient |
|---|---|---|
| `runs[]` harness, one or more legs | Complete system rows in Results, per-leg detail, exact counts and denominators; archive receipts in Runs | “No harness task runs yet”; no fabricated leaderboard rows |
| `runs[].windows` per instance | Harness wall-time bars with seconds and cap caveat; DOM values beside the chart | “Per-instance wall times were not recorded”; retain totals, omit the chart |
| `model_runs[].agentic` | Runs archive card and model detail branch with per-instance results, manifest, tokens/limits, and evidence; never a Results section | “No agentic outcome block was recorded” in Runs; do not infer task success from speed rows |
| `model_runs[].rows` with `ctx-sweep` | Runs archive card and model detail branch with prefill/decode curves and exact per-depth table; never a Results section | “No fast-perf throughput rounds yet” in Runs; if values are null, say “Not recorded” and omit the curve |
| `models[]` summaries | A labeled round index in Runs or Method, not a model leaderboard | Omit the index with an explanation if there are no summaries |
| `cohorts[]` / `uncohorted[]` | Static comparability notes in Runs or Method using generated dimensions | “No comparable set in this build”; never invent a cohort |
| `generations[]` | Rig history in Method | “Rig history was not recorded” |
| Unknown id | Not-found card and a way back | Keep the existing honest “No such run” behavior |

Results reads only `site.runs` for its harness evidence. `site.model_runs` must be merged into the Runs archive newest first and rendered by model detail branches for both agentic and ctx-sweep shapes. A schema-legal model run that has neither an `agentic` block nor a ctx-sweep shape must get an explicit unsupported-measurement state and its raw row table, not a silent empty card. The smoke walk must enumerate every id in both run arrays, assert their Runs/detail DOM branches, and assert that no model-only section appears on Results.

## 5. Acceptance criteria for the chosen direction

1. Exactly three top-level nav destinations are registered in `index.html`, `state.js`, `main.js`, and `tools/smoke.py` together.
2. Results contains only harness-lane evidence. Runs merges `site.runs` and `site.model_runs`, newest first; every published run and every lane shape has a non-empty rendered DOM branch in Runs/details at 1280px and 390px, including both agentic and ctx-sweep model branches. Empty lanes have useful, honest states.
3. Every visible canvas has a registered aria-label, nonzero opaque ink, correct host geometry, no page overflow, and an exact DOM value equivalent. `window.__errs == []` after every route.
4. The Results page has no compare checkboxes, `cmp` panel, coverage matrix, cohort/axis picker, or agentic/model-task/fast-perf/ctx-sweep section. Comparability is printed as a concrete note with its dimensions. The old `#/throughput` route redirects to `#/runs`, never to Results.
5. All source files remain at or below 400 lines; `site.json` remains the single generated data file, but a regenerated snapshot is never committed and CI generates the live snapshot; raw evidence and denominators remain visible.
6. Desktop, phone, keyboard, focus, contrast, and reduced-motion checks pass before the final live-site verification.
7. The local build/validation step confirms the raw DeepSeek run appears in generated output or reports a real blocker; `site.json` is restored to HEAD and never committed.

## 6. Blockers to resolve before implementation is declared complete

- Verify the stale snapshot locally without committing it: run `python3 -m bench build` and `python3 tools/validate_data.py`, confirm the raw DeepSeek run appears in generated output or report a real build blocker, then restore `site/public/data/site.json` to HEAD. Discard timestamp-only generated diffs before push rather than committing them. CI must generate the live snapshot; never hand-edit generated JSON.
- Add the required `window.__errs` error contract; the current app has no such global.
- Split `runsview.js` and the smoke checks before adding features, and bring the near-cap files back under budget.
- Fix canvas attach/size behavior and add DOM equivalents for canvas values.
- Replace the phone’s sideways heatmap with a responsive evidence representation.

The detailed file-by-file sequence and regression gates are in `plans/0002-site-v4-redesign.md`.
