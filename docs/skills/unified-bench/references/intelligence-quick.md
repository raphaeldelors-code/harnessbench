# intelligence-quick — fast capability signal

**Dimension:** harness or model. **Kind:** intelligence (quick). **Tooling:** Harbor, out-of-band.

## What it measures

Agent task resolution on a **small dataset subset / few trials** — a fast capability signal, not the
authoritative number. Used to shortlist before committing to a long run.

## Harbor basics (the repo's standing practice)

- Harbor runs **out-of-band in its own venv** (harbor 0.28.0). harnessbench does NOT depend on it;
  results come back as a **manual capture**. (`docs/HARBOR_EVAL.md` — "Do not add Harbor as a
  dependency" is compatible with "rely on Harbor": Harbor is a separate tool whose output you ingest.)
- Harbor's model backend points at the **llama-swap router** (`HB_BACKEND_URL`), so the served model
  still loads through the router — router-only rule holds.
- Typical invocation shape (verify the exact CLI against `harbor --help` before a real run):
  `harbor run --dataset <dataset>@<version> --agent <agent> --model <slug>`.

## Quick vs long

- **quick** = small subset (e.g. a sliced dataset, or a handful of trials) → minutes-to-an-hour.
- **long** = full dataset / more trials → hours. See `intelligence-long.md`.

## Dimension

- `--dimension model`: vary the model/quant, pin the agent. Answers "is this quant still capable?"
- `--dimension harness`: vary the agent, pin the model. Answers "which agent wins on this model?"

## Ingest

Harbor job dir → capture artifacts `harbor_job_result.json` + `per_trial_summary.json` → an
`agent_phase` row in `model_results.json` and/or an `agentic` block in the manifest. The exact
mapping is in `harnessbench-map.md`. Quick runs still get a full run record — label the verdict
`INFO`/`PARTIAL`/`PASS` from the recorded score, and say in `notes` that it is a quick subset.

## Caveats

- A quick subset is **not** comparable to a long full-dataset number (different instance sets →
  different `instance_set` fingerprints → they never cohort). State which subset in `notes`.
- Timeouts are real failures to record, never silent skips (the 2026-12-05 django/matplotlib lesson:
  a 0-byte patch under a timeout cap is a timeout, not a capability failure).
