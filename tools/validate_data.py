#!/usr/bin/env python3
"""Validate data files against JSON schemas; also validate harness CLI version pinning."""

from __future__ import annotations

import glob
import json
import sys

from jsonschema import Draft7Validator

CHECKS = [
    ("data/hardware.json", "schemas/hardware.schema.json"),
    ("site/public/data/site.json", "schemas/site.schema.json"),
    ("site/public/data/tuning.json", "schemas/tuning.schema.json"),
]
# runs/<id>/run.json is validated by the schema of its bench lane and its standard: a v2
# manifest (written by bench/records.py) is held to the canonical schema, a pre-standard run
# to the tolerant legacy one — those manifests carry whatever their writer wrote.
MANIFEST_SCHEMA = {
    ("harness", "v2"): "schemas/run_manifest.schema.json",
    ("harness", "legacy"): "schemas/legacy_run_manifest.schema.json",
    ("model", "v2"): "schemas/modelrun.schema.json",
    ("model", "legacy"): "schemas/modelrun.schema.json",
}
ROWS_SCHEMA = "schemas/model_results.schema.json"


def standard_of(manifest: dict) -> str:
    """Only a manifest that says so is v2; everything predating the standard is legacy."""
    return "v2" if manifest.get("standard") == "v2" else "legacy"


def kind_of(manifest: dict, run_id: str) -> str:
    """Which bench lane a run belongs to: explicit kind wins, an "m-" id prefix is
    the fallback, anything else is harness (every pre-lane manifest has no kind)."""
    kind = manifest.get("kind")
    if kind in ("harness", "model"):
        return kind
    return "model" if run_id.startswith("m-") else "harness"


def validate(path: str, schema_path: str) -> list[str]:
    with open(schema_path) as fh:
        schema = json.load(fh)
    with open(path) as fh:
        data = json.load(fh)
    errors = sorted(Draft7Validator(schema).iter_errors(data), key=lambda e: list(e.path))
    return [f"{'/'.join(map(str, e.path)) or '<root>'}: {e.message[:120]}" for e in errors]


def main() -> int:
    fails = 0
    for path, schema_path in CHECKS:
        errs = validate(path, schema_path)
        status = "ok" if not errs else "FAIL"
        print(f"[schema] {path}: {status}")
        for e in errs[:8]:
            print(f"   - {e}")
            fails += 1
    # cross-file: every run must reference a rig that exists in data/hardware.json
    with open("data/hardware.json") as fh:
        hw = json.load(fh)
    rig_ids = {h["id"] for h in hw}
    for manifest in sorted(glob.glob("runs/*/run.json")):
        with open(manifest) as fh:
            m = json.load(fh)
        kind = kind_of(m, manifest.split("/")[1])
        standard = standard_of(m)
        errs = validate(manifest, MANIFEST_SCHEMA[(kind, standard)])
        print(f"[schema] {manifest}: {'ok' if not errs else 'FAIL'} ({kind} lane, {standard})")
        for e in errs[:8]:
            print(f"   - {e}")
            fails += 1
        if m.get("hardware") not in rig_ids:
            print(f"[rig-ref] {manifest}: hardware '{m.get('hardware')}' not in {sorted(rig_ids)}")
            fails += 1
        # every run states its standard and its experimental position, so the site never has to
        # guess either: a pre-standard run gets them from tools/migrate_legacy.py, a new one from
        # bench/records.py. The schemas stay tolerant (they also validate a run mid-migration).
        absent = [key for key in ("standard", "kind", "dimensions", "varied", "baseline") if key not in m]
        if absent:
            print(
                f"[standard] {manifest}: declares none of {', '.join(absent)} — run tools/migrate_legacy.py"
            )
            fails += 1
        dims = m.get("dimensions") or {}
        if dims.get("rig") not in (None, m.get("hardware")):
            print(
                f"[rig-ref] {manifest}: dimensions.rig '{dims.get('rig')}' != hardware '{m.get('hardware')}'"
            )
            fails += 1
        if kind == "model":
            rows = manifest.replace("run.json", "data/model_results.json")
            if not glob.glob(rows):
                print(f"[model-rows] {manifest}: missing data/model_results.json")
                fails += 1
                continue
            errs = validate(rows, ROWS_SCHEMA)
            print(f"[schema] {rows}: {'ok' if not errs else 'FAIL'}")
            for e in errs[:8]:
                print(f"   - {e}")
                fails += 1
        elif not glob.glob(manifest.replace("run.json", "data/versions.json")):
            print(f"[rig-ref] {manifest}: missing data/versions.json (reproducibility contract)")
            fails += 1
    print("validate_data:", "OK" if fails == 0 else f"{fails} ERRORS")
    return 0 if fails == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
