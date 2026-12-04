# Harbor evaluation

The owner asked whether **Harbor** (harbor-framework/harbor, the Terminal-Bench team's framework
for evaluating agents) would suit harnessbench. Short answer: **no — but borrow its ideas.**

## What Harbor is

Harbor is a framework for running agent benchmarks at fleet scale:

- **Typed (Pydantic) task configs** — a task is a declarative object, not a shell script.
- **Mandatory pluggable environment definitions** — every task ships the environment it runs in.
- **Rewards produced by the task, never parsed from harness output** — the task itself grades.
- **Versioned datasets.**
- **Agent adapters** (claude-code, codex, openhands, …) and **cloud providers** (Daytona, Modal, …).
- A **React results viewer** in a monorepo; `harbor run --dataset X --agent Y`.

## What we adopt into harnessbench

Every one of these is already a rule here; Harbor simply states them as design. We formalize the
existing behaviour so the doc and the code agree:

| Harbor idea | Where it lives in harnessbench |
|---|---|
| Typed task configs | `bench/records.py` — `RunRecord` / `InstanceRecord` / `Verdict` dataclasses, validated against `schemas/` before a single byte is written |
| Task-produced rewards | `bench/grading.py` — the patch left in the worktree is graded by the official SWE-bench grader in a fresh container. Harness stdout is never parsed for success; a harness cannot mark itself resolved |
| Versioned datasets | `data/instances/<name>.json` + the `instance_set` dimension (`sha256-12` of the sorted ids); only runs over the same instance set compare |
| Declarative experiments | `profiles/*.json` (`bench/profiles.py`) — one file says what is fixed, what is varied, which legs; `hb profile run <id>` executes a whole comparable cohort in one rig session |
| One command per experiment | `hb profile run <id>` + `hb compare <a> <b>` — the comparability rule (`bench/cohort.py`) decides whether two runs may be shown together, and prints which dimension says no |

## What we reject, and why

- **Cloud-provider orchestration** (Daytona/Modal/…). This is one local rig — a single RTX 3090
  and one llama-swap server. There is no fleet to schedule; every run shares the same machine and
  the same model endpoint by construction.
- **Docker-environment-per-task.** We run the official `sweb.eval.*` images with one portable
  runtime mounted read-only at `/opt/hb` and per-harness homes. That is the environment model the
  SWE-bench grader itself expects; rebuilding it per task would change what is measured.
- **Dependency weight and the React monorepo.** Harbor's viewer is a React app in a monorepo;
  harnessbench stays a static site — vanilla ES modules, vendored Chart.js, no build step, one
  JSON file. The site's whole job is showing comparability honestly, and that needs no framework.

## Verdict

Harbor is well-designed and honest about the things that matter (typed records, task-produced
rewards, versioned datasets). It is solving a different problem: fleet-scale agent evaluation
across providers. harnessbench is one rig asking one question at a time. The ideas transfer; the
framework does not. **Do not add Harbor as a dependency.**
