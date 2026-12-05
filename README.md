# HarnessBench ⚡

**[📊 Live dashboard →](https://raphaeldelors-code.github.io/harnessbench/)**

**One local model. Many coding harnesses. Fully reproducible.**

HarnessBench measures how much *the agent harness* matters when the model is fixed: identical
SWE-bench tasks are run through registry harnesses, all pointed at **one local model served by
llama-swap** on a single RTX 3090. Patches are graded in official SWE-bench eval containers, so a
harness cannot mark itself resolved. Every run stores a manifest, exact component versions and the
raw patches — a third party can re-grade any published number without re-running the agents.

The rig also runs a second lane: **model bench rounds** — engine/quantization tuning of the same
served model. Two lanes answer two different questions, and their numbers are never mixed.

Two rules make the numbers mean something:

- **Comparability.** Every run declares its full experimental position (lane, harness, model,
  config fingerprint, dataset, instance set, rig). Two runs may be compared together only when
  every dimension but the varied one is identical; `hb compare <a> <b>` prints which dimension
  says no. Pre-standard runs are archived, never deleted, and never join a comparison.
- **One thing at a time.** Experiments are declared as profiles (`profiles/*.json`): exactly one
  axis varies, every leg executes in one rig session, so the legs are comparable by construction.

Docs: [ARCHITECTURE.md](docs/ARCHITECTURE.md) (layers and dependency direction) ·
[METHODOLOGY.md](docs/METHODOLOGY.md) (the rules, the noise floor, what nothing may claim) ·
[DATA_FORMAT.md](docs/DATA_FORMAT.md) (every published file, field by field) ·
[HARBOR_EVAL.md](docs/HARBOR_EVAL.md) (why not Harbor).

## The site

Three views, plain ES modules, one fetch of `site/public/data/site.json`, no build step, no
framework, no vendored libraries. All view state lives in the URL hash:

- **`#/results`** — a stat band, the leaderboard (one row per system, competition-ranked on
  resolved %, counts always paired with percentages), and a compare panel that prints a
  one-sentence verdict per pair: comparable, or exactly which dimension forbids it.
- **`#/runs`** — one card per published run, newest first; each run opens into a seven-question
  detail (what ran, why it matters, the metric, the setup, caveats, version, evidence links),
  the per-instance verdict table, and a wall-time chart beside the Wilson 95% CI.
- **`#/method`** — what is measured, how a run works, every metric definition, the datasets,
  the comparability rules, the rig generations, and the exact commands to add a run.

**The site ships empty by design.** `runs/` is empty on a fresh clone — the 2026-11 pilot runs
are quarantined in `archive/runs-2026-11/` and are never comparable to v2 rows. The views render
honest empty states until the first bench is published; `#/method#add-a-run` is how to fix that.

## Quickstart

```bash
make install            # pip install -e . + pre-commit hooks
make build serve        # rebuild site.json and preview the site at :8088
make validate           # schema-validate every published file (0 errors expected)
```

Running benches needs the model backend. Either containerised llama-swap
(`docker compose --env-file .env -f docker/docker-compose.yml up -d llamaswap`) or any
OpenAI/Anthropic-compatible endpoint (`export HB_BACKEND_URL=http://host:8080 HB_MODEL=<slug>`).
Eval containers reach the backend through `HB_CONTAINER_BACKEND_URL`; copy `.env.example` →
`.env` — see [CONTRIBUTING.md](CONTRIBUTING.md) for the path rules.

```bash
hb prep                       # clone instance repos, fetch base commits
hb run --harness opencode     # one harness over the instance set
hb eval --harness opencode    # official SWE-bench grading
hb report                     # leaderboard-style table from out/
hb profile run sb40-6way-harness   # a whole comparable experiment (see below)
hb validate && hb build       # publish: schema-check, then fold runs/ into site.json
```

`hb --help` teaches the workflow; `hb profile list` / `hb profile show <id>` say what the repo
can already ask.

## Layout

```
bench/           the runner package (`hb`)
  cli.py         entry point: prep smoke run eval run-mini report profile compare validate build
  config.py      env-driven dependency injection (HB_* vars) — the only config seam
  registry.py    harness registry: pinned versions, headless argv, endpoint env
  profiles.py    profiles/*.json → one rig session, every leg comparable by construction
  records.py     typed run records; schema-validated before a byte is written
  runner.py      per-instance eval-container execution
  grading.py     official SWE-bench grading — rewards come from here, never from harness stdout
  cohort.py      the comparability rule: which runs may be compared together
profiles/        declared experiments: sb40-6way-harness.json, model-round.json
runs/<id>/       one folder per harness run — run.json + data/ (results, windows, preds, versions)
runs/m-<id>/     one folder per model-lane round (kind:"model") — see docs/DATA_FORMAT.md
archive/         quarantined pre-v2 runs (runs-2026-11/); schema-tolerant, never comparable
data/            hardware.json (rig generations) · instances/ (instance-set id lists)
schemas/         JSON Schema for every published file, validated in CI
site/            build.py + public/ — static site: vanilla ES modules, no build step, no
                 vendored libraries, one generated data file. Views: results runs method;
                 all view state lives in the URL hash
tools/           validate_data.py · migrate_legacy.py · smoke.py · check_no_personal_paths.py
docs/            ARCHITECTURE · METHODOLOGY · DATA_FORMAT · HARBOR_EVAL
scripts/         portable runtime setup (node 22 + pinned harness CLIs)
docker/          Dockerfile.llamaswap + docker-compose.yml (the containerised backend)
```

## How-tos

### Add a harness

One entry in `bench/registry.py` (pinned version, headless argv, endpoint env), an install line
in `scripts/setup_hb.sh`, then `hb smoke --harness <name>` must exit 0 with a non-empty patch.
Full steps and the invocation-parity table: [CONTRIBUTING.md](CONTRIBUTING.md).

### Add a model

Serve it through the backend seam (a llama-swap entry, or any compatible endpoint via
`HB_BACKEND_URL`/`HB_MODEL`) and pin the harness home configs to it. To *compare* two served
models on one harness, list both in `profiles/model-round.json` and run the profile — the runner
swaps the served model per leg, so the legs cannot overwrite each other.

### Run a comparison

```bash
hb profile show sb40-6way-harness    # what it holds, what it varies, over which tasks
hb profile run sb40-6way-harness     # six harnesses, one fixed model, one rig session
hb compare <runA> <runB>             # controlled diff, or the dimension that forbids it
```

`records.py` writes the v2 manifest with explicit dimensions; `site/build.py` folds it into
`site.json`, cohorts included — the leaderboard and compare panel on `#/results` render from the
data alone.

## Gates

- **pre-commit**: ruff (check + format), detect-secrets, bandit, JSON/YAML validity, and a
  no-personal-paths guard (`/home/x`, `/Users/x` never appear in tracked files).
- **CI** (`.github/workflows/ci.yml`): lint → schema-validate all data → rebuild the site →
  headless-browser smoke at 1280 px and 390 px (every canvas paints pixels, no horizontal
  overflow, clean console) → Pages deploy.
- **Hardware**: [data/hardware.json](data/hardware.json) pins the rig as *generations*; a
  component change starts a new one, and runs across generations are not comparable.

## Contribute

See [CONTRIBUTING.md](CONTRIBUTING.md) — full steps for adding a harness, a model, or a model
round, plus the reproducibility contract every merged run must keep.
