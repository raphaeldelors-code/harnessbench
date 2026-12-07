# Round 2026-12-07 "harbor-tb21" — Terminal-Bench saturation probe (claude-code × qwen4-35b-a3b-iq4xs)

## Setup

- Framework: harbor 0.28.0, run out-of-band in its own venv on bench-rig-01. The no-harbor-dependency rule (docs/HARBOR_EVAL.md) stands — results are ingested as a manual capture, same as prior showdown ingests.
- Dataset: NovitaAI/tb21-code-debug — Terminal-Bench 2.1 code-debug subset, 20 sampled tasks (dockerized environment per task, task-native rewards).
- Agent: claude-code adapter, reasoning effort high, CLAUDE_CODE_MAX_OUTPUT_TOKENS=32000, --timeout-multiplier 2, workers=1.
- Backend: llama-swap v279 (8c8589e) production entry `qwen4-35b-a3b-iq4xs` (UD-IQ4_XS, MTP2 drafting, template default effort high) — same serving fingerprint ebe36cdc6fc5 as the 2026-12-06 model-round leg.
- Run window: two segments — started 2026-12-06 19:45 rig-local, paused by an infrastructure stand-down, resumed 2026-12-07 08:33–11:11 rig-local via `harbor job resume` (completed trials preserved). gpu_hours = sum of the 20 per-trial durations (31,317.7 s = 8.70 h); stand-down gaps excluded.

## Results (20 trials; verdicts are harbor task-native rewards)

- **Mean reward 0.55 — 11 resolved / 9 failed / 0 empty.** 1.26 resolved/GPU-h.
- Tokens: 40.9M input (**96.2% KV-cache hit**, 39.3M cached) / 1.7M output.
- 12 trials hit operating limits — 6 OutputTokenExceededError + 6 AgentTimeoutError — but 4 of those still resolved (schemelike-metacircular-eval; pypi-server, torch-pipeline-parallelism, kv-store-grpc). Failure ledger: 8 limit-driven + 1 clean (build-pov-ray).

**Resolved (11):** torch-tensor-parallelism, torch-pipeline-parallelism, pypi-server (name truncated in capture), merge-diff-arc-agi-task, schemelike-metacircular-eval, kv-store-grpc, build-cython-ext, fix-ocaml-gc, overfull-hbox, sqlite-db-truncate, cancel-async-tasks.

**Failed (9):** regex-chess, circuit-fibsqrt, cobol-modernization, write-compressor, build-pov-ray, path-tracing, gpt2-codegolf, make-doom-for-mips, make-mips-interpreter.

Longest trials: path-tracing 61 min, schemelike-metacircular-eval 52 min, regex-chess 51 min.

## Caveats

- Limit-driven failures are not pure capability scores: the 32k output cap and 2× agent timeout dominate the failure ledger; a higher operating point would likely resolve 1–2 more (not measured — it would change the operating point).
- encode/decode tok/s and request counts were not captured for this round (llama-swap buffers client SSE; no activity-dump attribution) — the perf block carries honest nulls plus token totals, cache share, error count and phase wall.
- Terminal-Bench task family — not comparable to sb40 (SWE-bench) leaderboard rows; the run carries an INFO verdict on its own.
- The pypi trial's name is truncated by harbor itself (`pypi-s...ZoD7`); canonical task terminal-bench/pypi-server, reward 1.0.

## Saturation verdict

Mid-range reward spread (0.55) with 9 climbable tasks → **tb21-code-debug is a usable, unsaturated bench at this operating point** (contrast: sb40 was ~87% saturated in the 2026-12-06 round). Failures cluster on esoteric/low-resource targets (MIPS ×2, COBOL, OCaml-adjacent, regex-chess, code-golf).

## Evidence

- Run `m-2026-12-07-harbor-tb21-qwen4-35b-a3b-iq4xs`: `data/harbor_job_result.json` (verbatim job aggregate), `data/per_trial_summary.json` (per-trial reward/exception/duration), `data/model_results.json` (agent_phase token row).
