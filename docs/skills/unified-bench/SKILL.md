---
name: unified-bench
description: Use when benching models/harnesses (perf/intelligence).
version: 1.0.0
author: Hermes Agent
license: MIT
metadata:
  hermes:
    tags: [bench, benchmark, harnessbench, llama-swap, harbor, rig]
    related_skills: [harnessbench-site-ops, agentic-coding-bench, evaluating-llms-harness, llama-swap-config]
---

# Unified bench

One entry point for every benchmark on the rig (rapha@192.168.8.158). It replaces ad-hoc bench
scripts and supersedes `agentic-coding-bench` / `evaluating-llms-harness` as the *orchestrator*;
those two remain the deep references for agentic-coding and lm-eval procedures respectively.

## When to Use

- You need prefill/decode throughput vs context for a model or quant -> `fast-perf`.
- You need a fast capability signal for a model or an agent -> `intelligence --depth quick`.
- You need the authoritative capability number -> `intelligence --depth long`.
- You are about to run anything GPU on the rig, or ingest a bench result into harnessbench.

Two axes decide everything:

- **Dimension — what you vary**: `harness` (the agent) or `model` (the engine/quant).
- **Kind — what you measure**: `fast-perf` (throughput), `intelligence-quick`, `intelligence-long`
  (capability). Quick = small dataset / few trials for fast signal; long = full dataset for the
  authoritative number.

## Hard rules (non-negotiable)

1. **GPU work ONLY via the llama-swap router** (`127.0.0.1:8080`, exclusive `gpu` group). Never a
   manual `llama-server`, never `systemctl stop/restart llama-swap`, never kill the router PID.
   Models load/unload through the router; forensics via `/var/log/llama-swap.log`.
2. **Intelligence + harness kinds rely on Harbor**, run **out-of-band in its own venv**
   (harbor 0.28.0). harnessbench never depends on Harbor — results are **ingested as captures**.
3. **fast-perf needs no Harbor** — it is direct serial router calls reading backend `timings`.
4. **Serial requests only** (one at a time per model, no `--parallel`) for perf cells.
5. Every published number must trace to a file under `runs/<id>/data/` (harnessbench rule #28).

## Subcommands (operations)

| operation | dimension | tooling | reference |
|---|---|---|---|
| `fast-perf` | model | router ctx sweep, no Harbor | `references/fast-perf.md` |
| `intelligence --depth quick` | harness or model | Harbor, small subset | `references/intelligence-quick.md` |
| `intelligence --depth long` | harness or model | Harbor, full dataset | `references/intelligence-long.md` |
| `ingest <harbor-job>` | both | capture -> harnessbench | `references/harnessbench-map.md` |
| `report` | both | rebuild + validate site | `references/harnessbench-map.md` |

## Dimension x kind matrix

- **model / fast-perf** — how fast does this engine/quant serve (pp + tps vs context depth)?
  Router-only. -> model lane, `verdict: INFO`.
- **model / intelligence** — is this quant/engine still capable? Harbor with the model varied,
  agent pinned. -> model lane, `agentic` block.
- **harness / intelligence** — which agent wins on the same model? Harbor with the agent varied,
  model pinned. -> harness lane.
- **harness / fast-perf** — not a real combination (harnesses are not "fast" in this sense); do not
  run it.

## Where results land (harnessbench)

Repo `raphaeldelors-code/harnessbench`, clone at `/opt/data/work/harnessbench`.

- **model lane** `runs/m-<date>-<slug>/` — engine/quant rounds (speed or agentic). Manifest
  `dimensions.kind="model"`; speed rounds pin `harness:"none"`, `instance_set:"none"`.
- **harness lane** `runs/<date>-<id>/` — agent comparison rounds. `dimensions.kind="harness"`.
- **cohorts**: only v2 runs of the same `kind`, pinned AND equal on every dimension except the
  axis, compare. Heterogeneous rounds (different configs/models) stay **uncohorted** — the site
  shows them alone with a reason. Do not force a cohort.
- `records.write_run()` is the **only** writer of `runs/`. Never hand-edit a published run.

Full repo map, ingest path, rebuild and CI: `references/harnessbench-map.md`.

## Quick start

```
# fast-perf: throughput vs context for one slug (router-only, serial)
# see references/fast-perf.md for the full script pattern

# intelligence quick signal (Harbor, out-of-band venv)
# see references/intelligence-quick.md

# after any run: rebuild + validate the site
python3 site/build.py && python3 tools/validate_data.py
```
