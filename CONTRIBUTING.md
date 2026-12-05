# Contributing

Thanks for making the harness arena bigger 🙌

## Add a harness (~20 lines)

1. **Registry entry in `bench/registry.py`** — binary path under the portable
   runtime (`/opt/hb`), the headless argv template, and env vars that point its
   API base at `$HB_CONTAINER_BACKEND_URL` — the URL reachable from *inside* the
   eval container, not `HB_BACKEND_URL` (the runner's own view). OpenAI-compatible
   harnesses take `OPENAI_BASE_URL = $HB_CONTAINER_BACKEND_URL/v1` (see
   `_V1` in `bench/registry.py`), Anthropic-style ones take `ANTHROPIC_BASE_URL`
   without the suffix. Harnesses that have no base-URL env var instead read a
   config file from their per-harness home (`RUNTIME_DIR/homes/<name>`), which
   `scripts/setup_hb_configs.sh` seeds — copy an existing entry (e.g.
   `deepseek-harness`, the simplest env-driven one) and pin the version explicitly.
2. **Install it into the portable runtime** — extend `scripts/setup_hb.sh`
   (npm/binary install into `$HB_RUNTIME_DIR`) and seed a home directory under
   `homes/<name>` in `scripts/setup_hb_configs.sh`.
3. **Smoke:** `hb smoke --harness <name>` must exit 0 with a non-empty patch.
4. **Run + grade:** `hb run --harness <name>` then `hb eval`. The runner writes
   `versions.json` automatically — commit it with the results, plus a
   `runs/<id>/run.json` manifest (schema in `schemas/`).
5. `make build && make validate && make smoke` and push — the dashboard picks
   the new harness up.

### Harness invocation parity

Copied from the `HARNESSES` registry in `bench/registry.py` — argv verbatim, plus
where each harness's endpoint comes from. Published runs cover a subset of these;
the site's leaderboard says who was measured on which run.

| harness | version | headless invocation | endpoint from |
|---|---|---|---|
| claude-code | 2.1.326 | `printf %s "$HB_TASK" \| claude --verbose --output-format=stream-json --permission-mode=bypassPermissions --print` | `ANTHROPIC_BASE_URL` env |
| pi | 1.5.2 | `pi --print --mode json --provider rig --model rig/$HB_MODEL --thinking off -- "$HB_TASK"` | seeded `homes/pi` provider config |
| deepseek-harness | 0.2.2-rc.3 | `dsh headless --json --permission-mode danger-full-access -- "$HB_TASK"` | `OPENAI_BASE_URL` env (`…/v1`) |
| opencode | 2.3.0 | `opencode run --model llamaswap/$HB_MODEL --format json --auto -- "$HB_TASK"` | seeded `homes/opencode` provider config |
| codex | 0.170.0 | `printf %s "$HB_TASK" \| codex exec --json --dangerously-bypass-approvals-and-sandbox` | own config under `homes/codex` (not seeded by `scripts/setup_hb_configs.sh`) |
| qwen-code | 0.28.0 | `qwen -y -p "$HB_TASK"` | `OPENAI_BASE_URL` (`…/v1`) + `OPENAI_MODEL` env |
| kimi-code | 2.6.3 | `kimi -p "$HB_TASK" --output-format stream-json` | own config under `homes/kimi-code` (not seeded by `scripts/setup_hb_configs.sh`) |
| grok | 1.0.89 | `grok -p "$HB_TASK" --always-approve --output-format json --disable-web-search` | own config under `homes/grok` (not seeded by `scripts/setup_hb_configs.sh`) |
| openclaw | 2026.6.35 | `openclaw agent --local --json --timeout 2100 --session-id "hb-$(date +%s%N)" -m "$HB_TASK"` | own config under `homes/openclaw` (not seeded by `scripts/setup_hb_configs.sh`) |
| hermes-agent | 0.23.1 | `/opt/hermes/bin/hermes -z "$HB_TASK" --yolo` in its own image (`nousresearch/hermes-agent:latest`) | `HERMES_*` env + its image config |
| mini-swe-agent | unpinned | legacy **host** lane (`hb run-mini`) driving `minisweagent.run.benchmarks.swebench` with its own `swebench.yaml` / `bench_local.yaml` in `$HB_MINI_DIR`; not an `HARNESSES` key, so not selectable with `--harness` | its own config files |

## Add a model to the harness lane

1. Serve it via the backend DI seam: add it to your llama-swap config
   (`docker/config/llama-swap.yaml` for Option A) or point `HB_BACKEND_URL` /
   `HB_MODEL` at any endpoint that speaks OpenAI/Anthropic-compatible APIs.
2. Pin every harness home config to the new model id (`scripts/setup_hb_configs.sh`).
3. Name the run `runs/<date>-<model>-sbNN-<n>way/`, write its `run.json`
   manifest, `make build`.

To *compare* two served models on one fixed harness instead of adding one, list both in
`profiles/model-round.json` and run `hb profile run model-round` — the runner swaps the served
model per leg (one record per leg, so legs never overwrite each other) and writes v2 manifests
that form a cohort automatically.

## Add a model bench round

A model round is an engine/quantization tuning experiment on one served model — see
[docs/METHODOLOGY.md](docs/METHODOLOGY.md), "Model bench lane". No runner is involved: you
import a capture you already measured.

1. **Run dir + id:** `runs/m-<date>-<slug>/` — the `m-` prefix is the lane marker (`kind` below is
   what actually decides it; the prefix is the fallback and keeps the two lanes unambiguous in
   listings). Ids are `m-YYYY-MM-DD-<slug>`, one dir per round; never overwrite a previous round.
2. **`run.json`** — model-run manifest (`schemas/modelrun.schema.json`): `schema_version`
   `hb-modelrun-v1`, `id`, `kind:"model"`, `date`, `title`, `model{slug,quant,family}`, `engine`,
   `verdict`, `hardware` (rig id, `bench-rig-01`), `notes` (provenance: where the raw capture came
   from and when it was captured).
3. **`data/model_results.json`** (`schemas/model_results.schema.json`) —
   `{"rows":[{leg, tag, in_tok, out_tok, pp, tps, draft, draft_acc}]}`, one record per measurement.
   Copy the capture's own labels: keep `tag` verbatim, derive `leg` mechanically (a `warm*` tag keeps
   leg `warm*`, otherwise the prefix before the first `-`). **Never invent leg names, leg meanings or
   flag settings** — if the capture does not say what a leg changed, the round simply does not know,
   and `notes` should say so.
4. **`verdict`** is yours to write, by hand, from the enum `INFO / KEEP / CONFIRM-KEEP / REVERT /
   UNDO`. The pipeline never computes one; a capture with no decision recorded is `INFO`. It only
   counts as a citable decision if the round clears the noise floor (median over ≥3 reps per cell,
   warm rows excluded) — record what the round actually holds if it doesn't.
5. `make build && make validate && make smoke` — `build.py` folds the round into `model_runs[]` /
   `models[]` (and into a cohort when its legs are comparable), and a new round needs no site code:
   the run list, the compare tables and the charts are all derived.

## Reproducibility contract (required for every merged run)

Harness lane:

- `runs/<id>/run.json` — manifest validated against `schemas/run_manifest.schema.json`.
- `runs/<id>/data/versions.json` — model + model_args, inference stack versions,
  per-harness versions, dataset, runner workers/timeout.
- One model per run; harnesses are the only variable.
- Grading only via the official grader (`hb eval`), never harness self-report.
- Keep `results.json` schema stable (harnesses/instances/mcnemar) — the site reads it.

Model lane (no `versions.json` — the manifest carries the pins instead):

- `runs/m-<id>/run.json` with `kind:"model"`, `model{slug,quant,family}`, `engine`, `verdict`.
- `runs/m-<id>/data/model_results.json` with the capture's rows and mechanically-derived legs.
- Provenance in `notes`, and the raw capture stays out of the repo (import it, don't commit it).

## Pitfalls learned while building

- `opencode-ai` on npm and `latest`/`beta` on GHCR are **stale v1**; the real v2
  image tag must be pinned explicitly; the v2 binary is musl-linked → ship
  Alpine's loader + libs beside it and exec through `ld-musl-x86_64.so.1`.
- `claude` npm install needs its install scripts (native binary); never `--ignore-scripts`.
- `@deepseek-ai/dsh` only publishes prereleases (pin `@0.2.2-rc.3` explicitly).
- llama-swap answers Anthropic `/v1/messages` **and** OpenAI `/v1/responses`
  natively — no bridge needed for claude-code or codex.
- Containers mount the portable runtime read-only at `/opt/hb`; any writable
  harness state must live in the bind-mounted per-harness home.
- Standard sweb.eval images lack `bash` in argv position 0 — entrypoint-aware
  argv in `bench/runner.py` handles custom vs standard images.
- llama-swap unloads models ~idle-TTL; a harness phase with zero LLM traffic for
  long stretches is suspicious (contamination/idle detection).

## Style & gates

- Runner code: stdlib only; `ruff` clean (check + format, enforced pre-commit/CI).
- Site: no framework, no CDN, no vendored libraries; every chart must render at 390px
  (`make smoke` fails otherwise).
- No personal absolute paths (`/home/x`, `/Users/x`) in tracked files — a
  pre-commit hook enforces this; use the `HB_*` env vars.
- Data files under 2 MB uncompressed, else gzip before commit.
