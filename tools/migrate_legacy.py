#!/usr/bin/env python3
"""One-shot migration: tag every pre-standard run as legacy and infer its dimensions.

Every run recorded before the standard existed gets `standard: "legacy"` plus a `dimensions`
block, so the site can say where each of them sat without pretending the record was ever
measured against that standard. Each dimension is read from the run's own files, and only
from them:

  kind              the bench lane (an explicit `kind`, else an "m-" id prefix)
  harness           the harness lane varies it, so null there; a model-lane round names it in
                    its id, else in its notes ("mini-swe-agent" -> the repo's tag `mini`);
                    a speed-only round ran no agent at all, so "none"; else "unknown"
  model             the manifest's model (a string on the harness lane, `model.slug` here)
  config_fingerprint  sha256-12 over the served stack in data/versions.json (engine,
                      model_args, strata_terminal, llama_swap) — the harness lane keeps that
                      file as its reproducibility contract. A model-lane capture records no
                      such stack, so it gets the literal "legacy": no digest is claimed for
                      a config that was never recorded.
  dataset           the manifest's dataset name; a model-lane round with no dataset field
                      inherits it from the harness-lane run whose instance ids are identical
  instance_set      sha256-12 of the sorted instance ids (results.json, or
                      agentic.per_instance); a speed-only round ran none, so "none"
  rig               the manifest's hardware id

`varied` is set where the run's own legs say what it moved: several harness legs on one model
-> ["harness"], several tuning legs on one model -> ["config_fingerprint"]. `baseline` is
null everywhere: no pre-standard manifest names a baseline run.

The migration only ever adds fields, never rewrites or removes one, and it refuses a
manifest already written to the standard (`standard: "v2"`). Re-running it changes nothing.

    python3 tools/migrate_legacy.py           # migrate in place
    python3 tools/migrate_legacy.py --check   # report, write nothing (exit 1 if unmigrated)
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from bench import records  # noqa: E402
from bench.registry import HARNESSES  # noqa: E402

RUNS = ROOT / "runs"

#: the versions.json keys that describe what was served, not which harness ran
SERVED_KEYS = ("engine", "model_args", "strata_terminal", "llama_swap")
#: notes say "mini-swe-agent"; the repo's tag for it (bench/grading.py) is "mini"
NOTE_HARNESSES = {"mini-swe-agent": "mini"}
#: header keys are rewritten in this order so a migrated manifest reads top-down
HEADER = ("schema_version", "standard", "kind", "id", "date")


def load(path: Path):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, json.JSONDecodeError):
        return None


def lane_of(manifest: dict, run_id: str) -> str:
    """Which bench lane a run directory belongs to (same rule as site/build.py)."""
    kind = manifest.get("kind")
    if kind in ("harness", "model"):
        return kind
    return "model" if run_id.startswith("m-") else "harness"


def instance_ids(run_dir: Path, manifest: dict) -> list[str]:
    """The tasks this run actually ran, from its own results."""
    results = load(run_dir / "data" / "results.json")
    if results and results.get("instances"):
        return list(results["instances"])
    per_instance = (manifest.get("agentic") or {}).get("per_instance") or []
    return [row["instance"] for row in per_instance if row.get("instance")]


def harness_value(manifest: dict, run_id: str, lane: str, ids: list[str]) -> str | None:
    """The agent harness a run pinned, or null when the run varied it."""
    if lane == "harness":
        legs = manifest.get("harnesses") or []
        return legs[0] if len(legs) == 1 else None
    if not ids:
        return records.NONE  # a speed-only round measured a served model, not an agent
    names = {**{name: name for name in HARNESSES}, **NOTE_HARNESSES}
    blob = " ".join(str(manifest.get(key, "")) for key in ("id", "title", "notes"))
    for needle in sorted(names, key=len, reverse=True):
        if needle in run_id or re.search(rf"\b{re.escape(needle)}\b", blob):
            return names[needle]
    return records.UNKNOWN


def config_value(run_dir: Path, lane: str) -> str:
    """A digest of the served stack where the run recorded one; "legacy" where it did not."""
    if lane != "harness":
        return records.LEGACY
    versions = load(run_dir / "data" / "versions.json") or {}
    served = {key: versions[key] for key in SERVED_KEYS if versions.get(key) is not None}
    if not served:
        return records.LEGACY
    return records.config_fingerprint(served)


def varied_value(run_dir: Path, manifest: dict, lane: str) -> list[str] | None:
    """What the run's own legs say it moved, when they say so."""
    if lane == "harness":
        return ["harness"] if len(manifest.get("harnesses") or []) > 1 else None
    legs = {
        row.get("leg") or "" for row in (load(run_dir / "data" / "model_results.json") or {}).get("rows", [])
    }
    measurable = {leg for leg in legs if not leg.startswith("warm") and leg != "agent_phase"}
    return ["config_fingerprint"] if len(measurable) > 1 else None


def dimensions_for(run_dir: Path, manifest: dict, lane: str, ids: list[str], dataset_names: dict) -> dict:
    model = manifest.get("model")
    if isinstance(model, dict):
        model = model.get("slug")
    dataset = manifest.get("dataset")
    if isinstance(dataset, dict):
        dataset = dataset.get("name")
    instance_set = records.instance_set_id(ids) if ids else records.NONE
    if not dataset:
        dataset = dataset_names.get(instance_set, records.UNKNOWN)
    return {
        "kind": lane,
        "harness": harness_value(manifest, run_dir.name, lane, ids),
        "model": model or records.UNKNOWN,
        "config_fingerprint": config_value(run_dir, lane),
        "dataset": dataset or records.UNKNOWN,
        "instance_set": instance_set,
        "rig": manifest.get("hardware") or records.UNKNOWN,
    }


def ordered(manifest: dict) -> dict:
    """Header keys first, everything else in its original order, the inferred block last."""
    out = {key: manifest[key] for key in HEADER if key in manifest}
    for key, value in manifest.items():
        if key not in out:
            out[key] = value
    for key in ("dimensions", "varied", "baseline"):
        if key in manifest:
            out[key] = manifest[key]
    return out


def migrate(check: bool) -> int:
    manifests = sorted(RUNS.glob("*/run.json"))
    # pass 1: the dataset names the harness lane recorded, keyed by the set it ran on
    dataset_names: dict[str, str] = {}
    for path in manifests:
        manifest = load(path) or {}
        if lane_of(manifest, path.parent.name) != "harness":
            continue
        dataset = (manifest.get("dataset") or {}).get("name")
        ids = instance_ids(path.parent, manifest)
        if dataset and ids:
            dataset_names.setdefault(records.instance_set_id(ids), dataset)

    changed = 0
    for path in manifests:
        run_dir = path.parent
        manifest = load(path)
        if manifest is None:
            print(f"[skip] {path}: unreadable manifest")
            continue
        if manifest.get("standard") == records.STANDARD_V2:
            print(f"[skip] {run_dir.name}: already standard v2")
            continue
        lane = lane_of(manifest, run_dir.name)
        ids = instance_ids(run_dir, manifest)
        dims = dimensions_for(run_dir, manifest, lane, ids, dataset_names)
        additions = {
            "standard": records.STANDARD_LEGACY,
            "kind": lane,
            "dimensions": dims,
            "varied": varied_value(run_dir, manifest, lane),
            "baseline": None,
        }
        stale = {k: v for k, v in additions.items() if manifest.get(k) != v}
        if not stale:
            print(f"[ok] {run_dir.name}: already migrated")
            continue
        changed += 1
        manifest.update(additions)
        print(
            f"[migrate] {run_dir.name} ({lane} lane): harness={dims['harness']} model={dims['model']} "
            f"config={dims['config_fingerprint']} dataset={dims['dataset']} set={dims['instance_set']} "
            f"varied={additions['varied']}"
        )
        if not check:
            path.write_text(
                json.dumps(ordered(manifest), indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
            )
    if check and changed:
        print(f"migrate_legacy: {changed} run(s) not migrated")
        return 1
    print(f"migrate_legacy: {'would update' if check else 'updated'} {changed} run(s) of {len(manifests)}")
    return 0


def main() -> int:
    return migrate("--check" in sys.argv)


if __name__ == "__main__":
    sys.exit(main())
