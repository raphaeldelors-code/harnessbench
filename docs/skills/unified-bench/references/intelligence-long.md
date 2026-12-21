# intelligence-long — authoritative capability number

**Dimension:** harness or model. **Kind:** intelligence (long). **Tooling:** Harbor, out-of-band.

## What it measures

Agent task resolution on the **full dataset / full trial count** — the authoritative capability
number for a model or harness. Slow (hours); run it when the quick signal says a candidate is worth
the time, or for a final comparison.

## Harbor (same practice as quick)

- Out-of-band in its own venv (harbor 0.28.0); harnessbench ingests the capture, no dependency.
- Model backend = llama-swap router (`HB_BACKEND_URL`); router-only rule holds.
- Full dataset, e.g. `terminal-bench@2.0` full, or the SWE-bench Verified instance set the repo uses.
- Verify the exact CLI against `harbor --help` before a real run; the repo's harbor round doc
  (`docs/ROUND-2026-12-07-harbor-tb21.md`) is the worked example.

## Long vs quick

- **long** = full dataset / more trials → the number you publish as the capability verdict.
- Never mix a long and a quick number in one cohort (different `instance_set` fingerprints).

## Dimension

- `--dimension model`: vary model/quant, pin agent → model lane, `agentic` block, verdict from the
  recorded score (PASS ≥3/10 resolved, PARTIAL 1–2, INFO 0 — the repo's showdown convention).
- `--dimension harness`: vary agent, pin model → harness lane.

## Ingest + report

Same capture path as quick (`harnessbench-map.md`). For a long run, fill the `agentic` block fully:
`n_instances / resolved / unresolved / empty`, optional `gpu_hours`, `resolved_per_gpu_h`, and the
`perf` sub-block (requests, in/out tokens, encode/decode medians, cache_pct, mtp_acc_pct) when the
capture measured it. `grading.py` (official SWE-bench F2P/P2P) is the only source of a reward.

## Caveats

- Record timeouts/errors honestly (a clean window records `errors: 0`; never omit a failed trial).
- Wall time is a measured quantity — keep `workers` constant across a round.
- A long run that hit a step cap without submitting is `empty`, not `unresolved`.
