#!/usr/bin/env python3
"""Aggregate every runs/<id>/ into site/public/data/site.json for the dashboard.

Two lanes share runs/. A manifest's optional `kind` picks the lane; absent means
"harness" (every run merged before the model lane existed), and an "m-" id prefix
is the fallback, so a model run can never leak into the 6-way harness grids.

Harness run: run.json (manifest), data/results.json, data/windows_*.jsonl,
data/versions.json. McNemar pairs are recomputed from per-instance grids when
missing, so every run always has a populated significance chart.

Model run: run.json (kind "model"), data/model_results.json. Rows are grouped
into input-size cells with per-leg medians; warm-up legs feed tables only. An
agentic showdown round passes its `agentic` outcome block — including the
`agentic.perf` agent-phase performance block — through untouched, and its
agent_phase row is raw-row only: agent-phase telemetry is a different
measurement condition from a tuning leg, so it joins neither the input-size
cells nor a model's tuning medians.

Comparability is computed here, not in the browser: every entry carries its
`standard` ("v2" for a manifest written by bench/records.py, "legacy" for a
pre-standard run) and the `dimensions` block that states its experimental
position, and `bench.cohort.cohorts` groups the v2 entries into the sets the
site may put in one chart. Legacy runs are published for read-only drill-down
and never reach a cohort, because their dimensions were inferred from files
that never measured them.
"""

from __future__ import annotations

import datetime
import gzip
import itertools
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from bench import cohort, records  # noqa: E402

OUT = ROOT / "site" / "public" / "data" / "site.json"
UNRECORDED = "unrecorded"


def _open(path: Path):
    gz = Path(str(path) + ".gz")
    p = gz if gz.exists() else path
    if not p.exists():
        return None
    return gzip.open(p, "rt") if p.suffix == ".gz" else open(p, encoding="utf-8")


def load(path: Path):
    fh = _open(path)
    if fh is None:
        return None
    with fh:
        return json.load(fh)


def read_jsonl(path: Path):
    fh = _open(path)
    if fh is None:
        return []
    with fh:
        return [json.loads(line) for line in fh if line.strip()]


def mcnemar_pairs(grid: dict[str, dict[str, str]], instances: list[str]) -> dict:
    """Exact McNemar discordant counts (a_only, b_only) for every harness pair."""
    names = sorted(grid)
    pairs = {}
    for a, b in itertools.combinations(names, 2):
        a_only = sum(1 for i in instances if grid[a].get(i) == "R" and grid[b].get(i) != "R")
        b_only = sum(1 for i in instances if grid[b].get(i) == "R" and grid[a].get(i) != "R")
        pairs[f"{a}|{b}"] = {"a_only": a_only, "b_only": b_only}
    return pairs


def legs_grid(results: dict) -> dict:
    """The per-leg verdict grid: `legs` on a v2 results.json, `harnesses` on a legacy one."""
    return results.get("legs") or results.get("harnesses") or {}


def windows_for(data: Path, name: str) -> list[dict]:
    # One row per instance: wall time sums ALL recorded windows (crash/retry
    # restarts included). Recording raw windows let ~0 s crashed starts pollute
    # p10/median (codex/grok medians read ~0 min with 40 real runs out of 80 rows).
    totals: dict[str, float] = {}
    for w in read_jsonl(data / f"windows_{name}.jsonl"):
        inst = w.get("instance_id") or w.get("inst") or w.get("instance")
        wall = w.get("wall_s")
        if wall is None and w.get("t0") is not None and w.get("t1") is not None:
            wall = w["t1"] - w["t0"]
        if inst and wall is not None:
            totals[inst] = totals.get(inst, 0.0) + wall
    return [{"inst": inst, "wall_s": wall} for inst, wall in totals.items()]


def kind_of(manifest: dict, run_id: str) -> str:
    """Which bench lane a run directory belongs to."""
    kind = manifest.get("kind")
    if kind in ("harness", "model"):
        return kind
    return "model" if run_id.startswith("m-") else "harness"


def standard_of(manifest: dict) -> str:
    """Which standard produced a run: only a manifest written by bench/records.py is v2."""
    value = manifest.get("standard")
    return records.STANDARD_V2 if value == records.STANDARD_V2 else records.STANDARD_LEGACY


def cohort_input(entry: dict) -> dict:
    """The view of a published run that bench.cohort.cohorts groups on."""
    return {
        "id": entry["id"],
        "standard": entry["standard"],
        "kind": entry["kind"],
        "legs": entry["legs"],
        "varied": entry["varied"],
        "dimensions": entry["dimensions"],
    }


def median(values: list) -> float | int | None:
    vals = sorted(v for v in values if v is not None)
    if not vals:
        return None
    mid = len(vals) // 2
    return vals[mid] if len(vals) % 2 else (vals[mid - 1] + vals[mid]) / 2


def is_warm(leg: str) -> bool:
    """Warm-up legs (warm, warm2, warm-a) are cold-load artifacts: never charted,
    never averaged into a median — they only belong in the raw-row table."""
    return leg.startswith("warm")


def is_agent(leg: str) -> bool:
    """The agent_phase leg of an agentic showdown round (schemas/modelrun.schema.json
    `agentic`): one row of median tok/s measured while mini-swe-agent worked, which is
    not a tuning-leg measurement. Raw-row only — it never enters cells or medians, so
    adding showdown rounds cannot move a tuning round's numbers."""
    return leg == "agent_phase"


def is_speed_row(row: dict) -> bool:
    """A row that measures a served model the way the tuning lane charts it."""
    leg = row.get("leg") or ""
    return not is_warm(leg) and not is_agent(leg)


def cell_label(in_tok) -> str:
    """Input-size bucket for a row, by nearest thousand tokens."""
    return UNRECORDED if in_tok is None else f"{max(1, int(in_tok / 1000 + 0.5))}k"


def model_cells(rows: list[dict]) -> list[dict]:
    """Per input-size cell, the median pp/tps of each measurable leg (the rep count
    tells the reader how much of the noise floor rule that cell actually meets)."""
    buckets: dict[str, dict] = {}
    for row in rows:
        if not is_speed_row(row):
            continue
        leg = row.get("leg") or ""
        bucket = buckets.setdefault(cell_label(row.get("in_tok")), {"in_tok": [], "legs": {}})
        if row.get("in_tok") is not None:
            bucket["in_tok"].append(row["in_tok"])
        bucket["legs"].setdefault(leg, []).append(row)
    cells = []
    for label, bucket in buckets.items():
        legs = {}
        for leg, group in bucket["legs"].items():
            legs[leg] = {
                "n": len(group),
                "pp": median([r.get("pp") for r in group]),
                "tps": median([r.get("tps") for r in group]),
            }
        cells.append({"cell": label, "in_tok": median(bucket["in_tok"]), "legs": legs})
    cells.sort(key=lambda c: (c["cell"] == UNRECORDED, c["in_tok"] if c["in_tok"] is not None else 10**12))
    return cells


def model_run(run_dir: Path, manifest: dict) -> dict | None:
    data = load(run_dir / "data" / "model_results.json")
    if not data:
        return None
    rows = data.get("rows", [])
    if not rows:
        # schemas/model_results.schema.json requires at least one row, and site.schema.json refuses
        # an empty rows[] — skip the round rather than emit a site.json that validate rejects.
        return None
    legs: list[str] = []
    for row in rows:
        leg = row.get("leg") or ""
        if not is_warm(leg) and leg not in legs:
            legs.append(leg)
    dims = manifest.get("dimensions") or {}
    entry = {
        "id": run_dir.name,
        "kind": "model",
        "date": manifest.get("date", run_dir.name[2:12]),
        "title": manifest.get("title", run_dir.name),
        "model": manifest.get("model", {}),
        "engine": manifest.get("engine", ""),
        "verdict": manifest.get("verdict", "INFO"),
        "hardware": manifest.get("hardware", "bench-rig-01"),
        "standard": standard_of(manifest),
        "dimensions": manifest.get("dimensions"),
        "bench_kind": "fast-perf" if dims.get("dataset") == "ctx-sweep" else "intelligence",
        "varied": manifest.get("varied"),
        "baseline": manifest.get("baseline"),
        "notes": manifest.get("notes", ""),
    }
    if manifest.get("profile"):
        entry["profile"] = manifest["profile"]
    agentic = manifest.get("agentic")
    if agentic:
        # passed through verbatim: the tally is the eval's and the agent-phase perf block is the
        # capture's (schemas/modelrun.schema.json → agentic.perf) — neither is re-derived here, and
        # a field the capture left unrecorded reaches the site as null rather than as a computed 0
        entry["agentic"] = agentic
    entry.update(
        {
            "n_rows": len(rows),
            "n_warm": sum(1 for r in rows if is_warm(r.get("leg") or "")),
            "legs": legs,
            "rows": rows,
            "cells": model_cells(rows),
        }
    )
    return entry


def model_summaries(model_runs: list[dict]) -> list[dict]:
    """Per served model: median decode/prefill over every tuning-leg row of its
    rounds, plus one verdict entry per round (so the site can show each round's
    delta against the medians of its sibling rounds). Agentic showdown rounds add
    agentic_runs and best_resolved — their score, not a speed measurement."""
    by_slug: dict[str, dict] = {}
    for mr in model_runs:
        slug = mr["model"].get("slug") or mr["id"]
        entry = by_slug.setdefault(
            slug,
            {"quant": "", "family": "", "engine": "", "tps": [], "pp": [], "scores": [], "rounds": []},
        )
        entry["quant"] = entry["quant"] or mr["model"].get("quant", "")
        entry["family"] = entry["family"] or mr["model"].get("family", "")
        entry["engine"] = entry["engine"] or mr.get("engine", "")
        measured = [r for r in mr["rows"] if is_speed_row(r)]
        entry["tps"].extend(r.get("tps") for r in measured if r.get("tps") is not None)
        entry["pp"].extend(r.get("pp") for r in measured if r.get("pp") is not None)
        ag = mr.get("agentic")
        if ag and ag.get("n_instances"):
            entry["scores"].append(ag.get("resolved", 0) / ag["n_instances"])
        entry["rounds"].append(
            {
                "id": mr["id"],
                "date": mr["date"],
                "verdict": mr["verdict"],
                "tps": median([r.get("tps") for r in measured]),
                "pp": median([r.get("pp") for r in measured]),
                "n_rows": len(measured),
                "legs": mr["legs"],
                "agentic": bool(ag),
            }
        )
    summaries = []
    for slug, entry in by_slug.items():
        rounds = sorted(entry["rounds"], key=lambda r: (r["date"], r["id"]))
        summaries.append(
            {
                "slug": slug,
                "quant": entry["quant"],
                "family": entry["family"],
                "engine": entry["engine"],
                "n_runs": len(rounds),
                "tps": median(entry["tps"]),
                "pp": median(entry["pp"]),
                "tps_range": [min(entry["tps"]), max(entry["tps"])] if entry["tps"] else None,
                "agentic_runs": len(entry["scores"]),
                "best_resolved": max(entry["scores"]) if entry["scores"] else None,
                "verdicts": rounds,
            }
        )
    summaries.sort(key=lambda m: m["tps"] if m["tps"] is not None else float("-inf"), reverse=True)
    return summaries


def build():
    runs = []
    model_runs = []
    for run_dir in sorted((ROOT / "runs").iterdir()):
        manifest = load(run_dir / "run.json") or {}
        if kind_of(manifest, run_dir.name) == "model":
            entry = model_run(run_dir, manifest)
            if entry:
                model_runs.append(entry)
            continue
        data = run_dir / "data"
        results = load(data / "results.json")
        if not results:
            continue
        grid = {name: h.get("per_instance", {}) for name, h in legs_grid(results).items()}
        mcn = results.get("mcnemar") or mcnemar_pairs(grid, results.get("instances") or [])
        harnesses = {}
        windows = {}
        for name, h in legs_grid(results).items():
            harnesses[name] = {k: v for k, v in h.items() if k != "resolved_ids"}
            wins = windows_for(data, name)
            if wins:
                windows[name] = wins
        versions = load(data / "versions.json") or {}
        entry = {
            "id": run_dir.name,
            "kind": "harness",
            "date": manifest.get("date", run_dir.name[:10]),
            "model": manifest.get("model", versions.get("model", "strata_iq3s")),
            "hardware": manifest.get("hardware", "bench-rig-01"),
            "rig_id": manifest.get("hardware", "bench-rig-01"),
            "standard": standard_of(manifest),
            "dimensions": manifest.get("dimensions"),
            "varied": manifest.get("varied"),
            "baseline": manifest.get("baseline"),
            "dataset": manifest.get("dataset", {}),
            "seed": manifest.get("seed"),
            "workers": manifest.get("workers"),
            "n_instances": len(results["instances"]),
            "instances": results["instances"],
            "harnesses": harnesses,
            "legs": list(harnesses),
            "windows": windows,
            "mcnemar": mcn,
            "versions": versions,
            "notes": manifest.get("notes", ""),
        }
        if manifest.get("profile"):
            entry["profile"] = manifest["profile"]
        runs.append(entry)
    generations = load(ROOT / "data" / "hardware.json") or []
    cohortable = [cohort_input(e) for e in runs + model_runs]
    groups = cohort.cohorts(cohortable)
    payload = {
        "generated": datetime.datetime.now(datetime.UTC).strftime("%Y-%m-%d %H:%M UTC"),
        "generations": generations,
        "runs": runs,
        "model_runs": model_runs,
        "models": model_summaries(model_runs),
        "cohorts": groups,
        "uncohorted": cohort.uncohorted(cohortable, groups),
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, separators=(",", ":")) + "\n", encoding="utf-8")
    print(
        f"wrote {OUT} ({OUT.stat().st_size} bytes, {len(runs)} harness + {len(model_runs)} model runs, "
        f"{len(groups)} cohorts)"
    )


if __name__ == "__main__":
    sys.exit(build())
