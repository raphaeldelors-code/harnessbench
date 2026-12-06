# Round 2026-12-06 "model-round" — 4-arm sb40 agentic showdown (claude-code)

## Setup

- Harness: claude-code 2.1.326 (bench registry pin), instance set `sb40_new` (40 instances), workers=1, HB_TIMEOUT=2700 s/instance.
- Backend: llama-swap v279 (8c8589e) on `http://127.0.0.1:8080` with its native `/v1/messages` Anthropic endpoint; every model load/unload routed through llama-swap (single RTX 3090).
- Rig: bench-rig-01, RTX 3090 24 GB, Ryzen 5 5600G; Strata terminal 0.2.28 (control 0.1.75.2), engine `0.1.73-linux-x86_64-cuda-cuda13`.
- Effort pins (mandate: `high`, just under xhigh, identical across arms where the knob exists):
  - `strata_qwen4`: Strata `--effort high`
  - `qwen3.8-27b-high`: llama.cpp `--chat-template-kwargs '{"reasoning_effort": "high"}'` (only delta vs the medium arm's script)
  - `qwen4-35b-a3b-iq4xs`: chat-template default (high)
  - `strata_iq3s`: native effort (xhigh) — `--effort` is Qwen4-only in Strata; documented caveat, not an equal-effort arm
- One model per leg; hard GPU reset + cold-start warmup gate (`_warmup`) before each leg. All four warmups served on attempt 1.
- Run window: 2026-12-06 03:38–16:34 UTC, `SHOWDOWN_END rc=0`. Config commits: llama-swap `f0ee5c8` + `cb2b80b`; harnessbench `d6a96ec`.

## Results (40 instances each; verdicts from the official swebench reports)

| Arm | Resolved | Wall (h) | Resolved/GPU-h | Input tok | Output tok |
|---|---|---|---|---|---|
| qwen4-35b-a3b-iq4xs (llama.cpp) | **36/40** | 2.57 | **13.99** | 30.7M | 433k |
| strata_qwen4 (Strata, effort high) | 36/40 | 2.93 | 12.29 | 31.2M | 347k |
| strata_iq3s (Strata, native xhigh) | 36/40 | 4.73 | 7.61 | 47.6M | 681k |
| qwen3.8-27b-high (llama.cpp) | CONTAMINATED | — | — | — | — |

- **Three-way quality tie**: all three clean legs resolve the same 36 instances and fail the same 4 (`psf__requests-1724`, `-1766`, `-1921`, `-2317`) — the hard floor of `sb40_new` for this model family (~90% ceiling, consistent with sb40 being near-saturated at the top).
- **Winner (tie broken on efficiency): `qwen4-35b-a3b-iq4xs` via plain llama.cpp** — best resolved/GPU-h (13.99) and fastest clean leg (2.57 h). Carried to the harbor multi-harness phase.
- Engine finding: for Qwen4-35B-A3B on this rig, plain llama.cpp outperforms Strata (13.99 vs 12.29 resolved/GPU-h; 2.57 h vs 2.93 h wall) at equal quality — Strata's MTP drafting did not translate into throughput on this agentic workload.
- iq3s caveat: native xhigh effort on the smallest model, but ~1.8× the input tokens of the qwen4 arms (more turns to solve) and the slowest leg.

## qwen3.8-27b-high arm — infrastructure failure (chat template), not a capability verdict

- All 40 instances: `ec=1` after ~180 s of claude-code retries, 0 B patches; grading recorded 40 empty submissions (verdict E).
- Root cause (llama-swap activity capture): **21,410 of 21,410 `/v1/messages` requests returned instant HTTP 500** (dur 2–3 ms, 0 tokens), each carrying a Jinja chat-template exception — the Qwen3-style template embedded in this GGUF raises `System message must be at the beginning` (line 110) against claude-code's agentic message structure (system/developer-role messages mid-history). The model never successfully received a single agentic request.
- The 55 single-turn `/v1/chat/completions` canaries returned 200 (compliant structure), which is why the warmup gate and smoke D passed. Process gap: no multi-turn claude-code smoke was run against this arm before the sweep — one 1-instance multi-turn smoke would have caught this in minutes.
- Not VRAM, not engine, not model quality: zero-input 500s at 2–3 ms are template-layer rejections before inference. Two `upstream process exited unexpectedly` events were logged in the window and no kernel OOM-kill was recorded; neither explains the failure mode.
- Clean-leg contrast (self-inflicted `/v1/messages` 500s = 0 for each): qwen4-llama 29,522 × 200; strata_qwen4 33,851 × 200; strata_iq3s 53,262 × 200. Activity exports contain boundary bleed from adjacent legs; attribution is by the `model` field.
- Re-run path (not done tonight): launch the 27B with a patched/tolerant `--chat-template` (or adjust the conversion so system/developer blocks are leading-only), validate with a multi-turn claude-code smoke, then re-run the 40-instance leg (~3–5 h). The winner determination rests on the three clean legs.

## Provenance

- Run records: `runs/m-2026-12-06-model-round-{strata_iq3s,strata_qwen4,qwen3.8-27b-high,qwen4-35b-a3b-iq4xs}/` (schema `hb-modelrun-v2`; `tools/validate_data.py` OK).
- Raw captures (rig, untracked per convention): `out/claude-code-*/{preds.json,activity.jsonl,versions.json}`; official swebench reports `openai__*.json` in the repo root.
- Speed nulls: claude-code streaming telemetry carries `pps/tps=-1` sentinels, so `model_results.json` rows encode/decode rates as null (schema-legal and honest) — the claim of this round is quality (resolved / resolved-per-GPU-h), not encode/decode speed.
