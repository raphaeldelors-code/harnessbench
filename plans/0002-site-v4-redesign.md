# Implementation plan — site v4 Field ledger

Date: 2026-12-28
Status: **planning only**. The recommended direction and the sequence below are not implemented by this document.

This plan implements **Direction 1 — Field ledger** from `docs/DESIGN_REVIEW_V4.md`: three top-level views (`Results`, `Runs`, and `Method`). **Results is harness-lane only.** Runs is the complete archive for both `site.runs` and `site.model_runs`, newest first, with agentic and ctx-sweep model-detail branches. The old `#/throughput` hash redirects to `#/runs`, never to Results.

## 1. Non-negotiable scope and data rules

- Phase 1 changes documentation only. Do not implement the site, edit benchmark data, run inference, contact a remote, change llama-swap configuration, or modify the original worktree.
- During an approved implementation phase, use only the existing generated `site/public/data/site.json` and existing files under `runs/` and `data/`. A local build may regenerate that file temporarily for verification, but never hand-edit or commit it; CI generates the live snapshot. Never invent a cohort, substitute placeholder rows, or turn a missing measurement into zero.
- Preserve the one-fetch architecture, raw evidence links, comparability dimensions, denominators, and the 400-line limit for every source file. Generated data remains reproducible through `python3 -m bench build` (which delegates to `site/build.py`).
- The committed snapshot is stale: `runs/m-2026-12-28-harbor-tb21-strata_deepseek41_iq1_s/` has raw evidence but is absent from the current `site.json`. A later implementation phase must run `python3 -m bench build` and `python3 tools/validate_data.py` locally, confirm the raw DeepSeek run appears in the generated output or report a real build blocker, then restore `site/public/data/site.json` to HEAD. No implementation commit includes regenerated JSON; before push, discard timestamp-only generated diffs rather than committing them. CI must generate the live snapshot.
- Do not restore the coverage matrix, cohort picker, axis picker, or controlled-diff panel. Remove the existing compare checkbox and `cmp` URL-state behavior; comparability is a static note derived from existing dimensions/cohorts.
- Every view or renderer change must include smoke/DOM coverage in the same commit. Every canvas change must also update `tools/smoke.py` `CANVASES` in that same commit, including when an existing canvas moves to another view.

## 2. Commit sequence

Each implementation commit is independently reviewable and leaves the site buildable. The common gates in §3 apply to every commit; the additional gate is specific to that feature. The snapshot verification below is a no-commit step, not an implementation commit.

### Commit 1 — `refactor(site): split run renderers and smoke helpers`

**Files**

- `site/public/app/runsview.js`: retain only run routing and the archive list; delegate detail rendering to new modules.
- `site/public/app/runsdetail.js` (new): harness run detail, seven-question disclosure, per-instance evidence, and wall-chart host.
- `site/public/app/runmodels.js` (new): model-run cards and agentic/ctx-sweep detail branches.
- `site/public/app/main.js`: update imports only; do not change the view registry in this refactor.
- `tools/smoke.py` and `tools/smoke_helpers.py` (new): move generic browser/canvas helpers out of the 398-line smoke file while retaining route registration and assertions.

**Regression checks**

Run the common gates in §3. Additionally, compare the rendered DOM before and after the refactor at 1280px and 390px: the same published run ids, lane labels, detail headings, evidence links, and canvas labels must be present. Walk every id in both `runs[]` and `model_runs[]`; no detail route may become a not-found page. Confirm all new Python and JavaScript files pass syntax/format checks and remain at or below 400 lines. This commit must not change generated data or add a view.

### Verification step — generated snapshot (no commit)

**Files**

- None. `site/public/data/site.json` is a local build artifact and is restored to HEAD; it is not part of any implementation commit.

**Regression checks**

1. Run `python3 -m bench build` and `python3 tools/validate_data.py` locally.
2. Confirm `m-2026-12-28-harbor-tb21-strata_deepseek41_iq1_s` appears in the generated `model_runs[]` output (and in the Runs/detail DOM when smoke is available). If it does not, stop implementation and report the actual build/validation blocker; restore the local generated file as below rather than dropping it, inventing values, or hand-editing generated JSON.
3. Run the common smoke/DOM gate against the temporary generated output so no previously visible lane disappears.
4. Restore `site/public/data/site.json` to HEAD with `git restore --source=HEAD -- site/public/data/site.json`. Before any push, discard only timestamp-only generated diffs; never commit a regenerated snapshot. CI must generate the live snapshot.

### Commit 2 — `feat(site): install the Field ledger shell and error contract`

**Files**

- `site/public/index.html`: three nav links only (`results`, `runs`, `method`); initialize `window.__errs = []` before the module and install `error`/`unhandledrejection` recording.
- `site/public/app/main.js`: register only the three views, handle the legacy Throughput redirect to `#/runs`, record route failures in `window.__errs`, and preserve the single `site.json` fetch.
- `site/public/app/state.js`: reduce `VIEWS` to the same three values and retain deep-link parsing.
- `site/public/app/throughput.js`: remove the top-level Throughput view registration; retain its renderers for the Runs model-detail commit.
- `site/public/style/tokens.css`, `site/public/style/redesign.css`, and `site/public/style/views.css`: apply the six named palette values, serif display/system sans/monospace type, left-aligned ledger rows, and the run-receipt rule. Split near-cap CSS rather than exceeding 400 lines.
- `tools/smoke.py`: update `VIEWS`, the checks dictionary, and DOM assertions in the same commit as the navigation change.

**Regression checks**

At both required viewports, assert the exact nav order `results`, `runs`, `method`, `aria-current` behavior, the default Results route, and `#/throughput` → `#/runs`. Assert `window.__errs` is exactly `[]` after every landing and detail route, with no console/page errors. Check the new tokens and typography for AA contrast, keyboard focus, 40px primary hit targets, reduced motion, and no horizontal page overflow. Run all common gates.

### Commit 3 — `feat(site): build the harness-only Results evidence ledger and remove controlled diff`

**Files**

- `site/public/app/results.js`: compose harness-only system rows, static comparability notes, caveat chips, and honest empty states. Do not render `site.model_runs` or any model/Throughput section.
- `site/public/app/resultrows.js` (new, if needed to stay within the cap): harness row and static-comparability rendering; do not add a picker or coverage matrix.
- `site/public/app/hero.js` and `site/public/app/scorecards.js`: replace decorative big-number/small-label treatment with complete phrases such as `6/6 = 100% resolved` and attached caveats.
- `site/public/app/ui.js`: shared formatting and explicit `Not recorded` handling for null measurements.
- `site/public/app/charts.js` and, where useful, `site/public/app/resultcharts.js` (new): direct-labeled harness wall charts plus exact DOM value tables/lists.
- `site/public/style/views.css` and `site/public/style/redesign.css`: responsive harness ledger and caveat styling.
- `tools/smoke.py`: replace the compare-checkbox/`cmp` assertions with DOM assertions for the harness-only Results contract; update `CANVASES` in the same commit if `charts.js` or any canvas label/host changes.

**Regression checks**

Derive expected values from the generated JSON, not from pixels or hard-coded screen text. Assert the existing harness outcomes `6/6` and `4/6`, their denominators, and every published harness row in Results. Assert that no agentic/model-task/fast-perf/ctx-sweep section or `site.model_runs` content appears on Results, and that there are no compare checkboxes, `#cmp`/controlled-diff panel, coverage matrix, or cohort/axis picker. For each visible canvas, assert registered aria-label, nonzero opaque ink, drawing bounds, and CSS/pixel geometry equal to its laid-out host (within rounding) at 1280px and 390px. Assert every plotted value has an exact DOM equivalent and nulls say `Not recorded`. Run the common gates.

### Commit 4 — `feat(site): make Runs a complete archive with model detail coverage`

**Files**

- `site/public/app/runsview.js`, `site/public/app/runsdetail.js`, and `site/public/app/runmodels.js`: render the run-receipt list and the harness/model detail branches without exceeding 400 lines per file. Merge `site.runs` and `site.model_runs` newest first.
- `site/public/app/throughput.js` (or a new `runperf.js` if needed to stay within the cap): export or adapt prefill/decode renderers for Runs model-detail branches only; do not register a fourth view or mount them in Results.
- `site/public/app/charts.js`: adjust the run wall chart and any model-detail curves only if needed for host geometry and direct DOM values; update `tools/smoke.py` `CANVASES` in the same commit.
- `site/public/app/ui.js`: shared status symbols, labels, and missing-value text.
- `site/public/style/views.css` and `site/public/style/redesign.css`: implement the receipt, plain provenance lines, and plain `Back to runs` links without arrow-suffixed links or middle-dot meta chrome.
- `tools/smoke.py`: remove the legacy top-level Throughput route assertions and move retained prefill/decode canvas checks to Runs model-detail paths; enumerate every id in `runs[]` and `model_runs[]`, assert newest-first ordering, lane labels, agentic/ctx-sweep branches, and the unknown-id `No such run` check; add explicit Results exclusion assertions.

**Regression checks**

At both viewports, assert one visible receipt per published run from both arrays, newest first, with lane, system, date, exact counts/denominators, and a working detail/evidence link. Visit every detail id and assert the appropriate harness, agentic, ctx-sweep, or explicit unsupported-measurement branch; no lane may be silently omitted. Assert `site.model_runs` is visible in the Runs archive and model detail branches while Results remains harness-lane only. Assert the legacy `#/throughput` hash redirects to `#/runs`, never Results. Assert all raw evidence links resolve to existing files and all missing telemetry says `Not recorded`. Run canvas geometry/ink checks where present and all common gates.

### Commit 5 — `feat(site): finish phone, accessibility, and lane-visibility gates`

**Files**

- `site/public/style/tokens.css`, `site/public/style/redesign.css`, and `site/public/style/views.css`: stack evidence on phones, remove the sideways task matrix/scroller, and provide 40px primary hit areas, visible focus, AA contrast, and reduced-motion behavior.
- `site/public/app/ui.js` and the view modules only where needed for semantic DOM and honest empty states.
- `site/public/index.html` and `site/public/app/main.js`: preserve the error-array contract and semantic shell.
- `tools/smoke.py` and `tools/smoke_helpers.py`: add the final responsive, geometry, error-array, Results harness-only, and Runs lane-shape assertions.

**Regression checks**

Run the complete route matrix at **1280×900** and **390×844**: all three landings, every published run detail in the generated inventory used for the check, the legacy Throughput redirect (which must land on `#/runs`), the omitted/stale id if still absent, and an unknown id. For every route assert `window.__errs == []`, no console/page errors, and `document.documentElement.scrollWidth <= window.innerWidth`; also assert the phone task evidence is not hidden behind a horizontal scroller. Enumerate every non-empty `site.json` lane shape—`runs`, `model_runs`, `models`, `cohorts`, `uncohorted`, and `generations`—and assert its required rendered DOM branch or an explicit honest empty state. Specifically assert both `model_runs[].agentic` and ctx-sweep rows are visible in Runs/details and absent from Results. Assert every visible canvas has nonzero ink and correct host geometry. Run all common gates.

## 3. Regression gates

Run the static gates for every implementation commit. Run the data/build and browser gates for every renderer commit; no implementation commit changes generated data. The no-commit snapshot verification in §2 is also required. Run the complete sequence before the final implementation commit. All commands below run from the repository root in the approved implementation environment; they are future implementation checks, not commands run to produce this planning commit.

```bash
pre-commit run --all-files
ruff check .
ruff format --check .
for f in site/public/app/*.js; do node --check "$f"; done
python3 tools/validate_data.py
wc -l site/public/app/*.js site/public/style/*.css tools/smoke.py site/build.py
```

For renderer verification, run the local build/validation and browser sequence against the temporary generated output, then restore the tracked snapshot:

```bash
python3 -m bench build
python3 tools/validate_data.py
# Confirm the raw DeepSeek run appears in generated output, or stop with a real blocker.
python3 tools/smoke.py
git restore --source=HEAD -- site/public/data/site.json
```

- `pre-commit`, Ruff check, and Ruff format check must all pass. `node --check` must be run on **every** app JavaScript file, including newly split modules.
- `python3 -m bench build` must regenerate the one `site.json` through the existing pipeline for local verification; rerun `python3 tools/validate_data.py` afterward and confirm the raw DeepSeek run appears or report a real blocker. Restore `site/public/data/site.json` to HEAD and never commit the regenerated file. A refactor-only commit must not include an unrelated timestamp-only generated-file change; before push, discard only timestamp-only generated diffs. CI, not an implementation commit, generates the live snapshot. Do not run inference or edit raw evidence to make a gate pass.
- `python3 tools/smoke.py` is permitted only after the corresponding implementation exists and the Playwright browser dependency is available. It starts a local static server and must pass at desktop 1280px and phone 390px.
- The line-count output must show no source file above 400 lines. If a near-cap file grows, split it in the same commit and update imports/smoke registration together.
- A commit is not complete until its feature-specific smoke and DOM assertions pass, including harness-only Results and complete Runs/model-detail coverage. A canvas change without a same-commit `CANVASES` update is a failed commit.

## 4. Final live-site verification

After all implementation commits pass locally and the site is deliberately deployed through the normal release process, verify the **live** site at `https://raphaeldelors-code.github.io/harnessbench/` rather than relying only on the local server. CI generates the live snapshot; do not expect a locally restored `site.json` to be committed or deployed.

1. Fetch the live `data/site.json` and confirm its generated timestamp and run inventory match the deployed CI build; confirm the raw DeepSeek run appears if no build blocker was reported, and confirm raw evidence links still point to real files.
2. Repeat the desktop 1280px and phone 390px route matrix on the live origin: Results, Runs, Method, every published detail, the legacy Throughput redirect (which must land on `#/runs`), and unknown ids. Assert Results is harness-lane only and Runs contains both run arrays newest first with agentic and ctx-sweep detail branches.
3. For every route, assert `window.__errs == []`, no console/page errors, no horizontal page overflow, all expected lane-shape DOM content, and correct canvas aria-label/ink/host geometry with exact DOM value equivalents.
4. Check keyboard navigation, focus visibility, 40px primary targets, contrast, and reduced motion on the live site. Record the verified URL, date, generated timestamp, and any remaining blocker in the release notes.

Do not push, deploy, or perform this live verification as part of the planning-only documentation commit.

## 5. Definition of done

The redesign is complete only when the recommended Field ledger is live, Results contains harness-lane evidence only, Runs shows every published entry from both `site.runs` and `site.model_runs` newest first with agentic and ctx-sweep detail branches, and Method remains available. The old controlled-diff interaction is gone, `#/throughput` redirects to `#/runs`, never Results, the generated snapshot is reproducible and validated locally without being committed, CI generates the live snapshot, all source files meet the 400-line cap, and the local plus live regression gates pass without unresolved errors.
