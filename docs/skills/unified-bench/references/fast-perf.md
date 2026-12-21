# fast-perf — context-depth throughput sweep

**Dimension:** model. **Kind:** fast-perf. **Tooling:** direct serial router calls, NO Harbor.

## What it measures

Prefill speed (`pp`, input tok/s) and decode speed (`tps`, output tok/s) as a function of context
depth, for one or more served models. Depths are fractions of each model's window:
`empty` (~0), `30pct`, `55pct`, `80pct`.

## When to use

- Sizing/placing a quant: does it fit in RAM+VRAM, or spill to NVMe (bandwidth wall)?
- Comparing a quant ladder of one base model (e.g. Qwen3.8-Flash-Next IQ3_S vs Q5 vs Q6).
- Any "how fast does this engine/quant serve" question. NOT a capability claim.

## Hard rules

- **Router-only.** Models load through llama-swap (exclusive `gpu` group). Never a manual
  `llama-server`, never restart the router. A cold load can take 100–350 s — guard with a sleep
  and poll the router health endpoint before the first timed request.
- **Serial only.** One request at a time per model (no `--parallel`). User's standing bench spec.
- **Metrics from backend `timings`**, never self-measured wall clock. `curl -w` wall time is a
  flagged fallback (`src: curl_fallback`) only.
- **Restore the default model last** (qwen4) so the router is left in a known state.

## Script pattern (the proven template)

See `ctx_bench.sh` / `ctx_bench_iq3s.sh` on the rig (`/opt/strata/`). Structure:

```
D=/var/tmp/ctxbench; RES=$D/results; API=http://127.0.0.1:8080
OUT=$RES/cells_<tag>.jsonl            # one file per sweep, own lock + DONE marker
MODELS="<slug>:<window> ..."          # slug:context-window pairs
for slug:window in $MODELS:
  wait for router health (sleep guard for cold load)
  for level in empty 30pct 55pct 80pct:
    build filler prompt to ~level*window tokens (shared prefix across levels)
    POST /v1/completions, read timings -> pp_tps, tg_tps, draft_n, draft_acc
    append row to $OUT
restore qwen4 (default) last
```

Row fields: `model, level, http, prompt_n, completion_n, src, pp_tps, tg_tps, draft_n, draft_acc,
gpu_util`. Keep `http!=200` rows (record the failure, don't drop it).

## Caveats you MUST carry into the report

- **`empty` cell is a cold-start artifact** — first request after load; pp is anomalously low
  (e.g. iq3s 274 vs ~2500 at depth). Label it, don't read it as steady-state.
- **pp at depth is INCREMENTAL prefill.** Filler prompts share a prefix, so the prompt cache makes
  most of the prompt free; `prompt_n` counts only newly-processed tokens and is **non-monotonic with
  depth** (80% can process fewer new tokens than 55%). The pp *rate* is still valid; the wall time
  is not full-prompt prefill.
- **tg is a short sample** (`completion_n` often only ~30 tokens). Treat as an estimate.
- **1 rep/cell is below the noise floor** (methodology wants ≥3 reps). The site shows a table, not
  a grouped bar chart — do not claim a cell-level comparison.

## Output → harnessbench

`cells_<tag>.jsonl` → ingest as **model-lane INFO rounds** (one run per slug), rows = depths.
Speed rounds pin `dimensions.harness:"none"`, `instance_set:"none"`, `verdict:"INFO"`. See
`harnessbench-map.md`. The 5 models swept on 2026-12-21 are the reference dataset
(`cells_main.jsonl` + `cells_iq3s.jsonl`, local copy in `/opt/data/cache/scratch/`).
