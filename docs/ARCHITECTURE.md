# Architecture

Three layers, one direction of dependency: **engine → data → site**. The engine writes run
directories, the build reads run directories, the site reads one generated JSON file. Nothing
reads anything backwards.

```
profiles/*.json ──┐
                  ▼
   hb ──► bench/ ──► runs/<id>/ ──► site/build.py ──► site/public/data/site.json ──► site/public/app/
              ▲                          ▲
        data/hardware.json ──────────────┘
```

## 1. The engine — `bench/`

One responsibility per module, every module importable and testable on its own.

| module | job |
| --- | --- |
| `cli.py` | the single `hb` entry point; parses argv, dispatches, nothing else |
| `config.py` | every machine-specific knob, read from `HB_*` env vars — the only place a path or a port appears |
| `registry.py` | the harness registry: one data entry per coding agent (pinned version, invocation, endpoint env) |
| `profiles.py` | loads and validates `profiles/*.json` — a declarative whole experiment (what is fixed, what is varied) |
| `runner.py` | orchestration: eval containers per instance, resume, patch capture |
| `telemetry.py` | wall-time windows + llama-swap activity counters |
| `grading.py` | grading adapters: official SWE-bench F2P/P2P → `Verdict` objects |
| `records.py` | the canonical run record: typed dataclasses, the dimension model, the atomic writer |
| `cohort.py` | the comparability rule over those dimensions, and the cohorts that follow from it |

Two rules the engine never breaks:

- **A reward comes from grading, never from the harness.** Harness stdout is never parsed for
  success; the patch left in the worktree is graded in a fresh container by `grading.py`.
- **One thing varies.** A profile names what is fixed and what is varied; running a profile
  executes every leg in one rig session, so the legs are comparable by construction.

## 2. The data layer — `runs/`, `data/`, `schemas/`

A run directory is the atom: `run.json` (manifest) + `data/` (results, windows, versions, preds).
The manifest declares the run's full experimental position in `dimensions`:

```json
{"kind": "harness", "harness": "pi", "model": "strata_iq3s", "config_fingerprint": "…sha256-12",
 "dataset": "sb40", "instance_set": "…sha256-12", "rig": "bench-rig-01"}
```

plus `standard` (`v2` for records written by `records.py`, `legacy` for the pre-standard runs
migrated by `tools/migrate_legacy.py`), `varied` (the axis the run intentionally varies) and
`baseline`.

**Comparability** is a property of those dimensions, not of a chart: two runs are comparable on
axis A iff they are equal on every dimension except A (and equal on `kind` — the harness lane and
the model lane never mix). `cohort.comparable()` implements the rule, `cohort.cohorts()` groups
runs that are mutually comparable, and `site/build.py` publishes those groups as `cohorts` so the
site never has to decide anything.

Every published file has a JSON Schema in `schemas/`, and `tools/validate_data.py` checks every
one of them in CI.

## 3. The site — `site/`

No build step, no framework: static HTML, vanilla ES modules, charts hand-drawn on canvas.

- `site/build.py` aggregates `runs/**` into `public/data/site.json` (runs, model runs, rig
  generations, cohorts, coverage). One file, fetched once.
- `public/index.html` is the app shell: nav + mount points, no content.
- `public/app/` — one module per view (`results.js`, `runsview.js`, `method.js`), plus `ui.js`
  (shared markup and number vocabulary), `state.js` (the URL hash *is* the view state) and
  `charts.js` (the house chart style).
- `public/style/` — `tokens.css`: design tokens and every component rule.

The site renders only what the data layer says is comparable, and says why the rest is excluded.

## 4. Gates

`make lint` (ruff), `make validate` (schemas), `make build` (site.json), `make smoke`
(headless render at 1280px and 390px). CI runs all of them on every push.
