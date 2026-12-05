# Data format

The shape of every published file, and of what `site/build.py` derives from them. The *why* of
each rule (verdict vocabulary, the noise floor, what neither lane may claim) lives in
[METHODOLOGY.md](METHODOLOGY.md); the layer structure lives in [ARCHITECTURE.md](ARCHITECTURE.md).
Every schema below is a file in `schemas/`, and `tools/validate_data.py` holds every published
file to it in CI.

`runs/` holds **two lanes** — and currently holds nothing: the site ships empty by design, and the
2026-11 pilot runs are quarantined in `archive/runs-2026-11/` (schema-tolerant, never comparable
to v2 rows, not published by `site/build.py`). A `<date>-…` dir is a *harness* run (harnesses
compared on a fixed model); an `m-<date>-…` dir is a *model* run (engine/quantization tuning
round). The manifest's
`kind` decides; when it is absent the `m-` id prefix is the fallback and anything else is
`harness`. They share the directory shape but not the data files.

## Harness run (`runs/<id>/`)

| File | Schema | What it holds |
|---|---|---|
| `run.json` | `run_manifest.schema.json` (v2) / `legacy_run_manifest.schema.json` (legacy) | the manifest — see below |
| `data/results.json` | — | roll-up: `instances[]`, per harness `{resolved, resolved_ids, empty, calls, wall_s, input_tokens, output_tokens, cache_tokens, resolved_per_gpu_h, per_instance{inst → R/E/T/U}}`, `mcnemar{"A\|B":{a_only,b_only}}` (recomputed from the per-instance grid at build time when absent) |
| `data/windows_<h>.jsonl` | — | one record per instance attempt: `harness`, `instance_id`, `t0`, `t1` (unix epochs) — the wall-time source |
| `data/preds_<h>.json.gz` | — | SWE-bench-style predictions: `instance_id`, `model_name`, `model_name_or_path`, `model_patch` (full unified diff). The reproducibility contract: a third party can re-grade without re-running the agents |
| `data/versions.json` | — | `model`, `model_args`, `engine`, `strata_terminal`, `llama_swap`, `gpu`, `dataset`, `harness_versions{…}`, `runner_workers`, `per_instance_timeout_s` — the exact component pins |
| `data/eval_<h>.json` | — | raw grading provenance; only present in the 2026-11-17 run, not produced by the current runner |

`R/E/T/U` per instance: resolved / empty patch / unresolved / timeout.

### The v2 manifest

A v2 run declares its full experimental position explicitly — the site never has to guess any of
it. Required: `schema_version` (`hb-run-v2`), `standard` (`"v2"`), `id`, `date`, `model`,
`hardware` (rig id), `dataset`, `dimensions`, `varied`.

```json
"dimensions": {
  "kind": "harness",              // which lane
  "harness": "pi",                // registry key, or null when the run varies it
  "model": "strata_iq3s",         // served slug, or null when the run varies it
  "config_fingerprint": "…",      // sha256-12 of engine/server config, or "legacy"
  "dataset": "sb40",              // profile id / dataset name
  "instance_set": "…",            // sha256-12 of sorted instance ids, or "legacy"
  "rig": "bench-rig-01"
}
```

Plus `varied` (the axis this run intentionally varies, e.g. `["harness"]`) and `baseline`
(the run id it is compared against, or null). v2 manifests are written by `bench/records.py`,
which validates against the schema *before* writing. `validate_data.py` enforces
`hardware == dimensions.rig` and that `dimensions.rig` names a rig in `data/hardware.json`.

### Legacy manifests

Pre-standard runs, migrated by `tools/migrate_legacy.py` — never deleted, never edited:
`standard: "legacy"` is added, `dimensions` is inferred where derivable (unresolvable fields
become `"legacy"` / `"unknown"`), `varied`/`baseline` where inferable, else null. The legacy
schema is deliberately tolerant; its `"legacy"`/`"unknown"` dimension values are treated as
unequal to anything, so a legacy run is **never comparable** to a v2 run and never joins a
cohort. The site badges them ⚠️ and never joins them to a comparison.

## Model run (`runs/m-<id>/`)

| File | Schema | What it holds |
|---|---|---|
| `run.json` | `modelrun.schema.json` | `schema_version` (`hb-modelrun-v1`/`-v2`), `id` (`m-YYYY-MM-DD-<slug>`), `kind:"model"`, `date`, `title`, `model{slug,quant,family}`, `engine`, `verdict`, `hardware`, `notes` (capture provenance); optional `profile`, `standard`/`dimensions`/`varied`/`baseline` (v2), `workers`, `seed`, and the optional `agentic` block |
| `data/model_results.json` | `model_results.schema.json` | `{"rows":[{leg, tag, in_tok, out_tok, pp, tps, draft, draft_acc}]}` — one record per measurement; `tag` is the raw capture label, `leg` the group it belongs to |

**Leg/tag convention (mechanical, never invented):** a row tagged `warm*` keeps leg `warm*`;
every other leg is its tag's prefix before the first `-` (`a-1` → `a`, bare `1` → `1`). The
original label survives verbatim in `tag`. **Leg meanings are not recorded in the source
capture** and are never back-filled by guessing — the site shows leg names as recorded, not as
flag settings. Warm rows are cold-load artifacts: excluded from every chart, cell and median,
kept dimmed in the raw table. `draft`/`draft_acc` are the capture's own speculative-decoding
counters, shown raw and undocumented.

**Verdict** is manual, from `INFO / KEEP / CONFIRM-KEEP / REVERT / UNDO` (plus `PASS`/`PARTIAL`
on agentic showdown rounds, read from the recorded score). A capture with no decision is `INFO`.

### The `agentic` block

Present only on agentic showdown rounds (mini-swe-agent × SWE-bench Verified): `n_instances`,
`resolved`, `unresolved`, `empty`, `per_instance[]` (instance, result, optional steps/credit/patch),
plus optional `steps_cap`, `temperature`, `partial_credit`, `gpu_hours`, `resolved_per_gpu_h`, and
`perf` (the agent-phase capture: requests, in/out tokens, encode/decode avg+med, cache_pct,
mtp_acc_pct, max_out, over-length counters, errors, phase_wall_s, cap_tokens, vram_gib).

`site/build.py` copies the block verbatim into `site.json` and computes nothing. **`null` in this
block means the capture did not record it — never zero, never a value inferred from a
neighbouring field.** The same rule is why the `agent_phase` row is never mapped onto
`encode_med`/`decode_med`: the published figures are not labelled as which statistic they are,
so copying them across would be a guess.

## What `site/build.py` derives (`site/public/data/site.json`)

One generated file, fetched once by the site. Top-level keys:

| Key | Contents |
|---|---|
| `generated` | build timestamp |
| `generations[]` | rig generations from `data/hardware.json` |
| `runs[]` | harness-lane runs: `id`, `kind`, `date`, `model`, `hardware`, `rig_id`, `standard`, `dimensions`, `varied`, `baseline`, `dataset`, `seed`, `workers`, `n_instances`, `instances[]`, `harnesses{…}`, `legs[]`, `windows[]` (per-instance t0/t1), `mcnemar{}`, `versions{}`, `notes`, `profile?` |
| `model_runs[]` | model-lane rounds: manifest fields (`title`, `model{…}`, `engine`, `verdict`, …) + `n_rows`, `n_warm`, `legs[]`, every `rows` record, `cells[]` (per input-size bucket `1k`/`2k`/`4k`/`unrecorded`: median `in_tok` and, per non-warm non-agent leg, median `pp`/`tps` with rep count), `agentic?` |
| `models[]` | per `model.slug`: `quant`/`family`/`engine`, `n_runs`, median `tps`/`pp` over its non-warm speed rows, `tps_range`, `agentic_runs`, `best_resolved`, `verdicts[]` (one per round) |
| `cohorts[]` | groups of v2 runs mutually comparable on one axis: `{id, axis, kind, held, runs, members[{run,label}]}` — computed by `bench/cohort.py`, published so the site never decides comparability |
| `uncohorted[]` | v2 runs that did not join any cohort (and why) |

`site/public/data/site.json` is validated against `schemas/site.schema.json`. It is generated
data: never hand-edited, rebuilt by `make build` / `hb build`.

## Experiment profiles (`profiles/*.json`)

A profile is a whole comparable experiment stated as data — validated against
`schemas/profile.schema.json`, and `validate_data.py` checks it too (id matches the file name,
`instance_set_ref` exists on disk):

| Field | Meaning |
|---|---|
| `id` | profile id, equals the file name |
| `kind` | `harness` or `model` — which lane the legs belong to |
| `dataset` + `instance_set_ref` | which tasks, and where their ids live (`data/instances/*.json`) |
| `vary` | exactly one axis: `["harness"]` or `["model"]` |
| `fix` | what is held: `model` (harness lane) or `harness` (model lane), plus optional `config_ref` (`env:HB_MODEL_ARGS`) |
| `legs` | the arms: harness registry keys, or `{model, quant?, family?}` objects for model rounds |
| `reps` | repeats per leg (`1` is the only value the runner implements today) |
| `workers` | instances in parallel |

Shipped profiles: `sb40-6way-harness` (six harnesses, one fixed model) and `model-round` (two
served models, one fixed harness). `hb profile run <id>` executes every leg in one rig session,
so the legs are comparable by construction.

## Rig record (`data/hardware.json`)

A list of **generations**, each `{id, generation, effective_from, description, cpu, memory, gpu,
board, storage{boot_data, secondary}, os, served_by, updated_utc, notes}` — validated against
`schemas/hardware.schema.json`. `id` is the stable rig reference every manifest carries as
`hardware`. For a hardware change, add a new generation (a new id); old runs keep pointing at the
old one, so every number stays attributable to the machine that produced it — and runs across
generations are not comparable.
