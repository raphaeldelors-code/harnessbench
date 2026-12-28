# Implementation plan — site v4 Field ledger

Date: 2026-12-28
Status: **planning only**. The recommended direction and the sequence below are not implemented by this document.

This plan implements **Direction 1 — Field ledger** from `docs/DESIGN_REVIEW_V4.md`: three top-level views (`Results`, `Runs`, and `Method`), with the fast-perf/Throughput evidence as a section of Results. The old `#/throughput` hash remains a compatibility redirect to `#/results?section=throughput`; it is not a fourth navigation destination.

## 1. Non-negotiable scope and data rules

- Phase 1 changes documentation only. Do not implement the site, edit benchmark data, run inference, contact a remote, change llama-swap configuration, or modify the original worktree.
- During an approved implementation phase, use only the existing generated `site/public/data/site.json` and existing files under `runs/` and `data/`. Never hand-edit `site.json`, invent a cohort, substitute placeholder rows, or turn a missing measurement into zero.
- Preserve the one-fetch architecture, raw evidence links, comparability dimensions, denominators, and the 400-line limit for every source file. Generated data remains reproducible through `python3 -m bench build` (which delegates to `site/build.py`).
- The committed snapshot is stale: `runs/m-2026-12-28-harbor-tb21-strata_deepseek41_iq1_s/` has raw evidence but is absent from the current `site.json`. A later implementation commit may regenerate the snapshot from those raw files. If the build cannot publish that run, stop and report the validation/build blocker rather than silently dropping it or editing the generated JSON.
- Do not restore the coverage matrix, cohort picker, axis picker, or controlled-diff panel. Remove the existing compare checkbox and `cmp` URL-state behavior; comparability is a static note derived from existing dimensions/cohorts.
- Every view or renderer change must include smoke/DOM coverage in the same commit. Every canvas change must also update `tools/smoke.py` `CANVASES` in that same commit, including when an existing canvas moves to another view.

## 2. Commit sequence

Each commit is independently reviewable and leaves the site buildable. The common gates in §3 apply to every commit; the additional gate is specific to that feature.

### Commit 1 — `refactor(site): split run renderers and smoke helpers`

**Files**

- `site/public/app/runsview.js`: retain only run routing and the archive list; delegate detail rendering to new modules.
- `site/public/app/runsdetail.js` (new): harness run detail, seven-question disclosure, per-instance evidence, and wall-chart host.
- `site/public/app/runmodels.js` (new): model-run cards and agentic/ctx-sweep detail branches.
- `site/public/app/main.js`: update imports only; do not change the view registry in this refactor.
- `tools/smoke.py` and `tools/smoke_helpers.py` (new): move generic browser/canvas helpers out of the 398-line smoke file while retaining route registration and assertions.

**Regression checks**

Run the common gates in §3. Additionally, compare the rendered DOM before and after the refactor at 1280px and 390px: the same published run ids, lane labels, detail headings, evidence links, and canvas labels must be present. Walk every id in both `runs[]` and `model_runs[]`; no detail route may become a not-found page. Confirm all new Python and JavaScript files pass syntax/format checks and remain at or below 400 lines. This commit must not change generated data or add a view.

### Commit 2 — `chore(site): regenerate the published snapshot from raw runs`

**Files**

- `site/public/data/site.json`: the only data file changed, and only by running `python3 -m bench build`.
- `site/build.py`: no change unless a build defect is found; if it must change, include the defect fix and its validation tests in this commit.
- `tools/validate_data.py`: no change unless a validator defect is found; any such change needs a focused regression test.

**Regression checks**

Run `python3 -m bench build`, then `python3 tools/validate_data.py`. Confirm the generated file is the sole generated artifact and that its `runs` and `model_runs` arrays agree with eligible raw manifests. Specifically verify that `m-2026-12-28-harbor-tb21-strata_deepseek41_iq1_s` is either present with its raw values or reported as a build/validation blocker. Do not include raw run edits, inference output, or unrelated generated files. Run the common smoke/DOM gate against the regenerated snapshot so no previously visible lane disappears.

### Commit 3 — `feat(site): install the Field ledger shell and error contract`

**Files**

- `site/public/index.html`: three nav links only (`results`, `runs`, `method`); initialize `window.__errs = []` before the module and install `error`/`unhandledrejection` recording.
- `site/public/app/main.js`: register only the three views, handle the legacy Throughput redirect, record route failures in `window.__errs`, and preserve the single `site.json` fetch.
- `site/public/app/state.js`: reduce `VIEWS` to the same three values and retain deep-link parsing.
- `site/public/style/tokens.css`, `site/public/style/redesign.css`, and `site/public/style/views.css`: apply the six named palette values, serif display/system sans/monospace type, left-aligned ledger rows, and the run-receipt rule. Split near-cap CSS rather than exceeding 400 lines.
- `tools/smoke.py`: update `VIEWS`, the checks dictionary, and DOM assertions in the same commit as the navigation change.

**Regression checks**

At both required viewports, assert the exact nav order `results`, `runs`, `method`, `aria-current` behavior, the default Results route, and `#/throughput` → `#/results?section=throughput`. Assert `window.__errs` is exactly `[]` after every landing and detail route, with no console/page errors. Check the new tokens and typography for AA contrast, keyboard focus, 40px primary hit targets, reduced motion, and no horizontal page overflow. Run all common gates.

### Commit 4 — `feat(site): build the Results evidence ledger and remove controlled diff`

**Files**

- `site/public/app/results.js`: compose separate harness-task and agentic model-task sections, static comparability notes, caveat chips, and honest empty states.
- `site/public/app/resultrows.js` (new, if needed to stay within the cap): row and static-comparability rendering; do not add a picker or coverage matrix.
- `site/public/app/hero.js` and `site/public/app/scorecards.js`: replace decorative big-number/small-label treatment with complete phrases such as `6/6 = 100% resolved` and attached caveats.
- `site/public/app/ui.js`: shared formatting and explicit `Not recorded` handling for null measurements.
- `site/public/app/charts.js` and, where useful, `site/public/app/resultcharts.js` (new): direct-labeled wall charts plus exact DOM value tables/lists.
- `site/public/style/views.css` and `site/public/style/redesign.css`: responsive ledger and caveat styling.
- `tools/smoke.py`: replace the compare-checkbox/`cmp` assertions with DOM assertions for the new Results contract; update `CANVASES` in the same commit if `charts.js` or any canvas label/host changes.

**Regression checks**

Derive expected values from the generated JSON, not from pixels or hard-coded screen text. Assert the existing harness outcomes `6/6` and `4/6`, their denominators, and every published agentic model outcome in separate lane sections. Assert there are no compare checkboxes, `#cmp`/controlled-diff panel, coverage matrix, or cohort/axis picker. For each visible canvas, assert registered aria-label, nonzero opaque ink, drawing bounds, and CSS/pixel geometry equal to its laid-out host (within rounding) at 1280px and 390px. Assert every plotted value has an exact DOM equivalent and nulls say `Not recorded`. Run the common gates.

### Commit 5 — `feat(site): move fast-perf curves into Results`

**Files**

- `site/public/app/throughput.js`: export section renderers used by Results rather than registering a fourth top-level view.
- `site/public/app/results.js` and `site/public/app/main.js`/`state.js`: mount the section and implement only the legacy-route compatibility redirect.
- `site/public/app/charts.js`: retain real prefill/decode curves with direct labels, or split curve rendering into a new module to respect the cap.
- `site/public/style/views.css`: style the section without a card grid or decorative meta strip.
- `tools/smoke.py`: move the prefill/decode entries to the Results `CANVASES` registry and add section/DOM checks; update the registry in the same commit as the canvas/renderer move.

**Regression checks**

Assert the Results section exposes every ctx-sweep run and every measured prefill/decode value as DOM text, including exact units (`tok/s`) and depth labels. Assert missing/null values are explained and do not produce a curve or a zero. Verify the old Throughput hash redirects and the new section renders at both widths. Check canvas ink/geometry and `CANVASES` registration, `window.__errs == []`, and no horizontal overflow. Run all common gates.

### Commit 6 — `feat(site): make Runs a complete archive of run receipts`

**Files**

- `site/public/app/runsview.js`, `site/public/app/runsdetail.js`, and `site/public/app/runmodels.js`: render the run-receipt list and the harness/model detail branches without exceeding 400 lines per file.
- `site/public/app/charts.js`: adjust the run wall chart only if needed for host geometry and direct DOM values; update `tools/smoke.py` `CANVASES` in the same commit.
- `site/public/app/ui.js`: shared status symbols, labels, and missing-value text.
- `site/public/style/views.css` and `site/public/style/redesign.css`: implement the receipt, plain provenance lines, and plain `Back to runs` links without arrow-suffixed links or middle-dot meta chrome.
- `tools/smoke.py`: enumerate every id in `runs[]` and `model_runs[]`, assert each lane shape's visible DOM branch, and retain the unknown-id `No such run` check.

**Regression checks**

At both viewports, assert one visible receipt per published run, newest first, with lane, system, date, exact counts/denominators, and a working detail/evidence link. Visit every detail id and assert the appropriate harness, agentic, ctx-sweep, or explicit unsupported-measurement branch; no lane may be silently omitted. Assert all raw evidence links resolve to existing files and all missing telemetry says `Not recorded`. Run canvas geometry/ink checks where present and all common gates.

### Commit 7 — `feat(site): finish phone, accessibility, and lane-visibility gates`

**Files**

- `site/public/style/tokens.css`, `site/public/style/redesign.css`, and `site/public/style/views.css`: stack evidence on phones, remove the sideways task matrix/scroller, and provide 40px primary hit areas, visible focus, AA contrast, and reduced-motion behavior.
- `site/public/app/ui.js` and the view modules only where needed for semantic DOM and honest empty states.
- `site/public/index.html` and `site/public/app/main.js`: preserve the error-array contract and semantic shell.
- `tools/smoke.py` and `tools/smoke_helpers.py`: add the final responsive, geometry, error-array, and top-level lane-shape assertions.

**Regression checks**

Run the complete route matrix at **1280×900** and **390×844**: all three landings, every published run detail, the omitted/stale id if still absent, and an unknown id. For every route assert `window.__errs == []`, no console/page errors, and `document.documentElement.scrollWidth <= window.innerWidth`; also assert the phone task evidence is not hidden behind a horizontal scroller. Enumerate every non-empty `site.json` lane shape—`runs`, `model_runs`, `models`, `cohorts`, `uncohorted`, and `generations`—and assert its required rendered DOM branch or an explicit honest empty state. Assert every visible canvas has nonzero ink and correct host geometry. Run all common gates.

## 3. Regression gates

Run the static gates for every implementation commit. Run the data/build and browser gates for every commit that changes generated data or a renderer, and run the complete sequence before the final implementation commit. All commands below run from the repository root in the approved implementation environment; they are future implementation checks, not commands run to produce this planning commit.

```bash
pre-commit run --all-files
ruff check .
ruff format --check .
for f in site/public/app/*.js; do node --check "$f"; done
python3 tools/validate_data.py
python3 -m bench build
python3 tools/validate_data.py
python3 tools/smoke.py
wc -l site/public/app/*.js site/public/style/*.css tools/smoke.py site/build.py
```

- `pre-commit`, Ruff check, and Ruff format check must all pass. `node --check` must be run on **every** app JavaScript file, including newly split modules.
- `python3 -m bench build` must regenerate the one `site.json` through the existing pipeline; rerun `python3 tools/validate_data.py` afterward. A refactor-only commit must not commit an unrelated timestamp-only generated-file change; run the build in a disposable copy when checking it. Do not run inference or edit raw evidence to make a gate pass.
- `python3 tools/smoke.py` is permitted only after the corresponding implementation exists and the Playwright browser dependency is available. It starts a local static server and must pass at desktop 1280px and phone 390px.
- The line-count output must show no source file above 400 lines. If a near-cap file grows, split it in the same commit and update imports/smoke registration together.
- A commit is not complete until its feature-specific smoke and DOM assertions pass. A canvas change without a same-commit `CANVASES` update is a failed commit.

## 4. Final live-site verification

After all implementation commits pass locally and the site is deliberately deployed through the normal release process, verify the **live** site at `https://raphaeldelors-code.github.io/harnessbench/` rather than relying only on the local server.

1. Fetch the live `data/site.json` and confirm its generated timestamp and run inventory match the deployed build; confirm the raw evidence links still point to real files.
2. Repeat the desktop 1280px and phone 390px route matrix on the live origin: Results, Runs, Method, every published detail, the legacy Throughput redirect, and unknown ids.
3. For every route, assert `window.__errs == []`, no console/page errors, no horizontal page overflow, all expected lane-shape DOM content, and correct canvas aria-label/ink/host geometry with exact DOM value equivalents.
4. Check keyboard navigation, focus visibility, 40px primary targets, contrast, and reduced motion on the live site. Record the verified URL, date, generated timestamp, and any remaining blocker in the release notes.

Do not push, deploy, or perform this live verification as part of the planning-only documentation commit.

## 5. Definition of done

The redesign is complete only when the recommended Field ledger is live, all three views and every published lane shape are visible at both required widths, the old controlled-diff interaction is gone, the generated snapshot is reproducible and validated, all source files meet the 400-line cap, and the local plus live regression gates pass without unresolved errors.
