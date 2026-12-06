"""Experiment profiles: one axis varied, every leg executed in a single rig session.

A profile states a whole experiment as data — what is fixed, what is varied, over which
instances — so `hb profile run <id>` yields a comparable cohort from one command instead of
N separate runs a reader later hopes were alike. `schemas/profile.schema.json` allows exactly
one varied axis, and running the legs back to back on one rig is what makes `bench.cohort`'s
"equal on every dimension but one" true rather than hoped for.
"""

from __future__ import annotations

import argparse
import datetime
import importlib
import json
import os
import subprocess
from pathlib import Path

from bench import config as C
from bench import grading, records, registry
from bench import runner as R
from bench import telemetry as T
from bench.records import Dimensions, RunRecord
from bench.util import read_json

PROFILES = records.REPO_ROOT / "profiles"
PROFILE_SCHEMA = records.REPO_ROOT / "schemas" / "profile.schema.json"


class ProfileError(RuntimeError):
    """A profile that cannot be run as stated. Nothing is executed when this is raised."""


def ids() -> list[str]:
    """Every profile this repo ships."""
    return sorted(path.stem for path in PROFILES.glob("*.json"))


def load(profile_id: str) -> dict:
    """`profiles/<id>.json`, held to its schema before anything is executed."""
    path = PROFILES / f"{profile_id}.json"
    if not path.is_file():
        raise ProfileError(f"no profile named {profile_id!r}; available: {', '.join(ids()) or 'none'}")
    doc = json.loads(path.read_text(encoding="utf-8"))
    _validate(doc, path)
    if doc["id"] != profile_id:
        raise ProfileError(f"{path.name} declares id {doc['id']!r}, not {profile_id!r}")
    return doc


def _validate(doc: dict, path: Path) -> None:
    try:
        from jsonschema import Draft7Validator
    except ImportError as exc:  # state what is missing rather than run an unvalidated experiment
        raise ProfileError("jsonschema is required to run a profile") from exc
    schema = json.loads(PROFILE_SCHEMA.read_text(encoding="utf-8"))
    errors = sorted(Draft7Validator(schema).iter_errors(doc), key=lambda e: list(e.path))
    if errors:
        detail = "; ".join(f"{'/'.join(map(str, e.path)) or '<root>'}: {e.message}" for e in errors[:6])
        raise ProfileError(f"profile.schema.json refuses {path.name}: {detail}")


def leg_labels(profile: dict) -> list[str]:
    """What each leg is called: the harness it varies, or the model it varies."""
    if profile["kind"] == "harness":
        return list(profile["legs"])
    return [leg["model"] for leg in profile["legs"]]


def instance_ids(profile: dict) -> list[str]:
    """The tasks every leg runs — one list, shared by construction."""
    path = records.REPO_ROOT / profile["instance_set_ref"]
    if not path.is_file():
        raise ProfileError(f"{profile['instance_set_ref']} not found — add it, then `hb prep`")
    return sorted(row["instance_id"] for row in read_json(path))


def describe(profile: dict) -> str:
    """A profile in plain language: what `hb profile show` prints, and what a run starts with."""
    held = {key: value for key, value in profile["fix"].items() if key != "config_ref"}
    held.setdefault("rig", profile["fix"].get("rig") or C.rig_id())
    lines = [
        f"{profile['id']} — {profile['kind']} lane, varies {profile['vary'][0]}",
        "  held:   " + ", ".join(f"{key}={value}" for key, value in held.items()),
        "  legs:   " + ", ".join(leg_labels(profile)),
        f"  tasks:  {profile['instance_set_ref']} ({profile['dataset']})",
    ]
    if profile.get("notes"):
        lines.append(f"  why:    {profile['notes']}")
    return "\n".join(lines)


def serve(model: str) -> None:
    """Point the engine and the harness registry at one served model.

    The registry builds each harness's endpoint env at import time, so changing the model
    means reloading it — otherwise a model round would run every leg against whatever
    `HB_MODEL` was when the CLI started.
    """
    os.environ["HB_MODEL"] = model
    C.MODEL = model
    importlib.reload(registry)


def preflight(profile: dict) -> None:
    """Refuse an experiment the rig cannot honour, before hours of legs are spent on it.

    An unreachable backend is a warning, not an error: this container has no backend, and the
    rig decides what it serves.
    """
    rig = profile["fix"].get("rig")
    if rig and rig != C.rig_id():
        raise ProfileError(f"{profile['id']} may only run on {rig}; this machine is {C.rig_id()} (HB_RIG)")
    for leg in profile["legs"]:
        name = leg if profile["kind"] == "harness" else profile["fix"]["harness"]
        if name not in registry.HARNESSES:
            raise ProfileError(f"{name!r} is not in the harness registry — add it to bench/registry.py first")
    fixed = profile["fix"].get("model")
    if fixed:
        _check_served(fixed)


def _check_served(model: str) -> None:
    served = _backend_models()
    if served and model not in served:
        raise ProfileError(f"the backend serves {', '.join(served)} — not the fixed model {model!r}")
    if not served:
        print(f"warning: cannot read {C.BACKEND_URL}/v1/models; confirm the rig is serving {model}")


def _backend_models() -> list[str]:
    r = subprocess.run(
        ["curl", "-s", "-m", "10", C.BACKEND_URL + "/v1/models"],
        capture_output=True,
        text=True,
    )
    try:
        return [str(entry.get("id")) for entry in json.loads(r.stdout)["data"]]
    except (ValueError, KeyError, TypeError, AttributeError):
        return []


def _warmup(model: str) -> None:
    """Hard-reset the GPU, then cold-start `model` through the router.

    A strata cold load (engine spin-up, first-time fetches) can outlast a whole
    instance timeout, so a leg's budget must start warm. The kill patterns live
    in a script file, so no pkill can match this caller's own command line. Two
    attempts; a backend that will not serve refuses the leg outright.
    """
    subprocess.run(["sudo", "-n", "bash", "/opt/scripts/bench-transition.sh"], capture_output=True, text=True)
    body = json.dumps(
        {
            "model": model,
            "messages": [{"role": "user", "content": "ping"}],
            "max_tokens": 16,
            "temperature": 0,
        }
    )
    for attempt in (1, 2):
        r = subprocess.run(
            [
                "curl",
                "-s",
                "-m",
                "2400",
                "-H",
                "content-type: application/json",
                "-d",
                body,
                C.BACKEND_URL + "/v1/chat/completions",
            ],
            capture_output=True,
            text=True,
        )
        if r.returncode == 0 and '"choices"' in r.stdout:
            print(f"warmup {model}: served (attempt {attempt})", flush=True)
            return
        print(f"warmup {model} attempt {attempt}: rc={r.returncode} {r.stdout[:160]}", flush=True)
    raise RuntimeError(f"warmup failed for {model!r} — refusing to run a leg on a broken backend")


def _run_leg(harness: str, tag: str, label: str, instances: list[str], workers: int) -> list:
    """One leg end to end: containers, official grading, then graded instance records.

    `tag` keys the leg's out dir and its eval report id, so legs that share a harness and
    differ only in the served model cannot overwrite each other; `label` is what the results
    grid publishes the leg under.
    """
    od = C.OUT / tag
    od.mkdir(parents=True, exist_ok=True)
    R.purge_contents(str(od))
    R.cmd_run(argparse.Namespace(harness=harness, tag=tag, inst=instances, resume=False, workers=workers))
    grading.cmd_eval(argparse.Namespace(harness=harness, tag=tag))
    return grading.collect_leg(tag, instances, leg=label)


def _versions(tag: str) -> dict:
    """The leg's version stamp — the reproducibility contract, and the config digest's input."""
    path = C.OUT / tag / "versions.json"
    return read_json(path) if path.is_file() else {}


def _fingerprint(versions: dict) -> str:
    """sha256-12 over how the model was *served*: the config a cohort has to share."""
    return records.config_fingerprint({key: versions.get(key) for key in records.SERVED_CONFIG_KEYS})


def run(a) -> int:
    """Execute a whole profile as one rig session and write its run record(s)."""
    profile = load(a.id)
    if profile.get("reps", 1) > 1:
        raise ProfileError(
            f"{profile['id']} asks for reps={profile['reps']}, and this repo has no aggregation rule "
            "for a repeated leg yet — set reps to 1 rather than average away the variance"
        )
    preflight(profile)
    instances = instance_ids(profile)
    C.DATASET = str(records.REPO_ROOT / profile["instance_set_ref"])
    rig = profile["fix"].get("rig") or C.rig_id()
    workers = profile.get("workers", 2)
    overwrite = bool(getattr(a, "overwrite", False))
    if not overwrite:
        taken = [rid for rid in _planned_ids(profile) if (records.REPO_ROOT / "runs" / rid).exists()]
        if taken:
            raise ProfileError(
                f"runs/{' and runs/'.join(taken)} already exist — --overwrite replaces them; "
                "refusing to spend the legs and then throw the record away"
            )
    print(describe(profile))
    print(f"\n{len(instances)} instances × {len(profile['legs'])} legs, one session on {rig}", flush=True)
    written = (
        _run_harness(profile, instances, rig, workers, overwrite)
        if profile["kind"] == "harness"
        else _run_models(profile, instances, rig, workers, overwrite)
    )
    for path in written:
        print(f"wrote {path.relative_to(records.REPO_ROOT)}")
    return 0


def _planned_ids(profile: dict) -> list[str]:
    """The run ids this profile would write today — worth knowing before the first leg runs."""
    date = _today()
    if profile["kind"] == "harness":
        return [f"{date}-{profile['id']}"]
    return [f"m-{date}-{profile['id']}-{leg['model']}" for leg in profile["legs"]]


def _run_harness(profile: dict, instances: list[str], rig: str, workers: int, overwrite: bool) -> list[Path]:
    """The harness lane: one run record, one leg per harness, the axis left null in `dimensions`."""
    serve(profile["fix"]["model"])
    attempts, costs, windows, versions = [], {}, {}, None
    for leg in profile["legs"]:
        print(f"\n=== leg {leg} ===", flush=True)
        attempts += _run_leg(leg, leg, leg, instances, workers)
        costs[leg] = grading.leg_cost(leg)
        windows[leg] = T.windows(str(C.OUT / leg))
        versions = versions or _versions(leg)
    date = _today()
    record = RunRecord(
        id=f"{date}-{profile['id']}",
        date=date,
        dimensions=Dimensions(
            kind="harness",
            harness=None,
            model=profile["fix"]["model"],
            config_fingerprint=_fingerprint(versions or {}),
            dataset=profile["dataset"],
            instance_set=records.instance_set_id(instances),
            rig=rig,
        ),
        varied=tuple(profile["vary"]),
        legs=tuple(profile["legs"]),
        profile=profile["id"],
        model=profile["fix"]["model"],
        dataset_instances=len(instances),
        dataset_source=profile["instance_set_ref"],
        workers=workers,
        notes=profile.get("notes", ""),
        instances=tuple(attempts),
        leg_cost=costs,
    )
    return [records.write_run(record, versions=versions, windows=windows, overwrite=overwrite)]


def _run_models(profile: dict, instances: list[str], rig: str, workers: int, overwrite: bool) -> list[Path]:
    """The model lane: one record per leg, because a model manifest names exactly one model.

    Each leg pins every dimension, so the round's axis survives as a cohort across the leg
    records — which is also what makes the pair comparable rather than merely adjacent.
    """
    harness = profile["fix"]["harness"]
    written = []
    for leg in profile["legs"]:
        model = leg["model"]
        serve(model)
        _check_served(model)
        _warmup(model)
        print(f"\n=== leg {model} ===", flush=True)
        tag = f"{harness}-{model}"
        attempts = _run_leg(harness, tag, model, instances, workers)
        versions = _versions(tag)
        date = _today()
        record = RunRecord(
            id=f"m-{date}-{profile['id']}-{model}",
            date=date,
            dimensions=Dimensions(
                kind="model",
                harness=harness,
                model=model,
                config_fingerprint=_fingerprint(versions),
                dataset=profile["dataset"],
                instance_set=records.instance_set_id(instances),
                rig=rig,
            ),
            varied=(),
            legs=(model,),
            profile=profile["id"],
            model=model,
            model_quant=leg.get("quant", ""),
            model_family=leg.get("family", "local"),
            title=f"Agentic showdown round - {profile['dataset']} {model} x {harness}",
            engine=str(versions.get("engine") or records.UNKNOWN),
            dataset_instances=len(instances),
            dataset_source=profile["instance_set_ref"],
            workers=workers,
            notes=profile.get("notes", ""),
            instances=tuple(attempts),
            leg_cost={model: grading.leg_cost(tag)},
        )
        written.append(
            records.write_run(
                record,
                versions=versions,
                windows={model: T.windows(str(C.OUT / tag))},
                overwrite=overwrite,
            )
        )
    return written


def show(a) -> int:
    """Print one profile without running it."""
    print(describe(load(a.id)))
    return 0


def list_profiles(_a=None) -> int:
    """Print every profile and the axis each one varies."""
    found = ids()
    if not found:
        print("no profiles — add profiles/<id>.json (see schemas/profile.schema.json)")
        return 0
    for profile_id in found:
        profile = load(profile_id)
        print(
            f"{profile_id:<24} {profile['kind']:<8} varies {profile['vary'][0]:<18} {len(profile['legs'])} legs"
        )
    return 0


def _today() -> str:
    return datetime.date.today().isoformat()
