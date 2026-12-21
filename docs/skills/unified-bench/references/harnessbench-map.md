# harnessbench map — repo, lanes, ingest, rebuild, CI

Repo: `github.com/raphaeldelors-code/harnessbench` (public, GitHub Pages).
Local clone: `/opt/data/work/harnessbench`. CLI: `python3 -m bench` (alias `hb`).
Site: `https://raphaeldelors-code.github.io/harnessbench/`.

## Layout

```
runs/<id>/run.json            manifest (one per run)
runs/<id>/data/…              measurement rows + captures (the only traceable source)
bench/                        records.py (write_run = ONLY writer), cohort.py, grading.py,
                              registry.py, runner.py, profiles.py, cli.py
schemas/*.schema.json         modelrun / run_manifest / model_results / site / hardware
site/build.py                 -> site/public/data/site.json
site/public/app/*.js          modular site (hash router, vendored Chart.js UMD)
tools/validate_data.py        schema + cross-file validation (the CI gate)
tools/smoke.py                headless browser checks (desktop 1280 + phone 390)
.github/workflows/ci.yml      the ONLY workflow: lint -> site -> gated deploy
archive/runs-2026-11/         quarantined legacy runs — never delete
```

## The two lanes

- **model lane** `runs/m-<date>-<slug>/`, `kind:"model"`. Engine/quant rounds — speed (fast-perf)
  or agentic (intelligence). Manifest carries an optional `agentic` block; rows live in
  `data/model_results.json`.
- **harness lane** `runs/<date>-<id>/`, `kind:"harness"`. Agent-comparison rounds; needs
  `data/versions.json` (reproducibility contract).

## v2 manifest essentials (model lane)

Required: `schema_version:"hb-modelrun-v2"`, `standard:"v2"`, `id` (`^m-\d{4}-\d{2}-\d{2}-.+`),
`kind:"model"`, `date`, `title`, `model{slug,quant,family}`, `engine`, `verdict`,
`hardware:"bench-rig-01"`, `notes`, `dimensions`, `varied`.

`dimensions` (all required): `kind:"model"`, `harness`, `model`, `config_fingerprint`, `dataset`,
`instance_set`, `rig:"bench-rig-01"`.

- **Speed round (fast-perf):** `harness:"none"`, `instance_set:"none"`, `dataset:null`,
  `config_fingerprint:null` (or a real 12-hex digest if you recorded one), `varied:[]`.
- **Agentic round:** `harness:"<agent>"`, real `instance_set` digest, `varied:[]` (one leg),
  plus the `agentic` block.

`verdict` enum: `INFO KEEP CONFIRM-KEEP REVERT UNDO PASS PARTIAL`. Characterization rounds = `INFO`.
Showdown rounds read from the recorded score: PASS ≥3/10, PARTIAL 1–2, INFO 0.

## Row schema (`data/model_results.json`, `additionalProperties:false`)

Each row: `leg, tag, in_tok, out_tok, pp, tps, draft, draft_acc` (pp/tps/draft nullable).
`leg` = tag prefix before the first dash. `in_tok` = prompt tokens ACTUALLY processed (backend
`prompt_n`), never a nominal value. Cells on the site are bucketed by `cell_label(in_tok)` =
nearest thousand (`f"{max(1,int(in_tok/1000+0.5))}k"`).

## Cohorts (cohort.py) — read before expecting a comparison

`comparable(a,b,axis)` requires: both `standard:"v2"`, same `kind`, and **every dimension except
the axis pinned (`is_pinned`: not null/unknown/legacy/"") AND equal**. `"none"` counts as pinned on
purpose. Consequence: rounds that differ in `config_fingerprint`/`model`/`dataset` never cohort —
they show as **uncohorted** with a stated reason. Do not force a cohort; heterogeneous
characterization (e.g. a 5-model ctx sweep) is legitimately uncohorted.

## Ingest path

1. `records.write_run()` is the ONLY writer of `runs/`. Never hand-edit a published run.
2. Harbor results: run out-of-band, then ingest `harbor_job_result.json` + `per_trial_summary.json`
   as the capture; map to an `agent_phase` row and/or the `agentic` block.
3. fast-perf `cells_<tag>.jsonl` → one model-lane INFO run per slug, rows = depths (see
   `fast-perf.md`). Keep failure rows.

## Rebuild + validate + CI

```
python3 site/build.py          # rebuild site/public/data/site.json   (make build)
python3 tools/validate_data.py # schema + cross-file gate             (make validate)
make lint                      # pre-commit: ruff, detect-secrets, bandit, no-personal-paths
```

CI is the single `ci.yml`: lint → site (schema validate + build + Playwright smoke desktop+phone)
→ gated `deploy` (Pages). A red lint blocks deploy. Verify after deploy:
`curl https://raphaeldelors-code.github.io/harnessbench/data/site.json` and check the new run id
appears.

## Hardware note (honesty)

`data/hardware.json` `bench-rig-01` still describes the **old** rig (Ryzen 5 5600G, 64 GB). The box
that ran the 2026-12-21 sweeps is i5-14600K / 128 GB / RTX 3090. The manifest `hardware` field is a
const (`"bench-rig-01"`), so reference that id, but **state the spec discrepancy in `notes`** — do
not silently publish a stale rig description as current.
