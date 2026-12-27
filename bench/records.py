"""The canonical run record: typed records, the dimension model, and the writer that publishes them.

A run's experimental position is the `dimensions` block, declared once here and read everywhere
else; `bench.cohort` turns the comparability rule built on it into the groups the site renders.
`write_run()` is the only way a run reaches runs/: it validates the manifest against its lane's
schema before staging the directory, so a record that does not state its position never lands.
"""

from __future__ import annotations

import dataclasses
import hashlib
import itertools
import json
import os
import shutil
from collections.abc import Iterable, Mapping
from pathlib import Path
from typing import Any

STANDARD_V2 = "v2"
STANDARD_LEGACY = "legacy"
UNKNOWN = "unknown"
LEGACY = "legacy"
#: a dimension that does not apply to this measurement at all — a speed-only round ran no agent
#: and no instances. Unlike unknown/legacy it is a real value: such rounds compare with each
#: other, never with a round that did run an agent.
NONE = "none"

#: every dimension a run declares, in the order the site lists them
DIMENSIONS = ("kind", "harness", "model", "config_fingerprint", "dataset", "instance_set", "rig")
#: the dimensions a reader may pick as the axis of a comparison (kind, instance_set and rig never vary)
AXES = ("harness", "model", "config_fingerprint", "dataset")
#: the versions.json keys that describe how the model was *served* — deliberately not `model`,
#: which is a dimension of its own, so a model showdown keeps one config fingerprint across legs
SERVED_CONFIG_KEYS = ("engine", "model_args", "strata_terminal", "llama_swap")


def digest12(value: str) -> str:
    """Short stable id for a set or a config — long enough to never collide, short enough to read."""
    return hashlib.sha256(value.encode("utf-8")).hexdigest()[:12]


def instance_set_id(instance_ids: Iterable[str]) -> str:
    """sha256-12 of the sorted instance ids: two runs share it iff they ran the same tasks."""
    return digest12("\n".join(sorted(instance_ids)))


def config_fingerprint(config: Mapping[str, Any] | str) -> str:
    """sha256-12 over the served engine/server config a run ran against."""
    blob = config if isinstance(config, str) else json.dumps(config, sort_keys=True, separators=(",", ":"))
    return digest12(blob)


@dataclasses.dataclass(frozen=True)
class Verdict:
    """What grading decided about one instance. Never derived from harness output."""

    RESOLVED = "resolved"
    PARTIAL = "partial"
    UNRESOLVED = "unresolved"
    EMPTY = "empty"

    state: str
    f2p_passed: int = 0
    f2p_total: int = 0
    p2p_passed: int = 0
    p2p_total: int = 0
    credit: float = 0.0
    source: str = "swebench"

    @property
    def resolved(self) -> bool:
        return self.state == self.RESOLVED


@dataclasses.dataclass(frozen=True)
class InstanceRecord:
    """One task, one attempt: the verdict plus the cost of getting there.

    `leg` names the side of the run this attempt belongs to — the harness, model or config
    being varied. It is empty when the run has a single leg.
    """

    instance_id: str
    verdict: Verdict
    leg: str = ""
    wall_s: float | None = None
    calls: int | None = None
    input_tokens: int | None = None
    output_tokens: int | None = None
    cache_tokens: int | None = None
    patch: str | None = None


@dataclasses.dataclass(frozen=True)
class Dimensions:
    """The full experimental position of a run; a dimension is None only when the run varies it."""

    kind: str
    harness: str | None
    model: str | None
    config_fingerprint: str
    dataset: str
    instance_set: str
    rig: str

    def as_dict(self) -> dict:
        return dataclasses.asdict(self)


#: Verdict state -> the one-letter code the results grid and the site use
VERDICT_CODE = {
    Verdict.RESOLVED: "R",
    Verdict.PARTIAL: "P",
    Verdict.UNRESOLVED: "U",
    Verdict.EMPTY: "E",
}


@dataclasses.dataclass(frozen=True)
class RunRecord:
    """A whole run: the manifest fields plus its legs and per-instance records.

    One record type for both bench lanes; `dimensions.kind` decides which manifest shape
    `to_manifest()` produces, and a model-lane round fills the title/engine/verdict fields.
    """

    id: str
    date: str
    dimensions: Dimensions
    varied: tuple[str, ...]
    legs: tuple[str, ...]
    baseline: str | None = None
    profile: str | None = None
    model: str = ""
    dataset_name: str = ""
    dataset_instances: int = 0
    dataset_source: str = ""
    workers: int | None = None
    seed: int | None = None
    notes: str = ""
    instances: tuple[InstanceRecord, ...] = ()
    #: per-leg cost that cannot be attributed to one instance (the activity feed is per request,
    #: not per task): {"leg": {"calls": …, "input_tokens": …, "output_tokens": …, "cache_tokens": …}}
    leg_cost: Mapping[str, Mapping] = dataclasses.field(default_factory=dict)
    title: str = ""
    engine: str = ""
    verdict: str = "INFO"
    model_quant: str = ""
    model_family: str = "local"

    def to_manifest(self) -> dict:
        """The manifest as its lane's schema expects it, dimensions block included."""
        head = {
            "standard": STANDARD_V2,
            "kind": self.dimensions.kind,
            "id": self.id,
            "date": self.date,
            "hardware": self.dimensions.rig,
        }
        if self.dimensions.kind == "model":
            head["schema_version"] = "hb-modelrun-v2"
            head["title"] = self.title or f"{self.dimensions.model or 'model round'} round"
            head["model"] = {
                "slug": self.model or self.dimensions.model or UNKNOWN,
                "quant": self.model_quant or UNKNOWN,
                "family": self.model_family,
            }
            head["engine"] = self.engine or UNKNOWN
            head["verdict"] = self.verdict
            if self.instances and len(self.legs) <= 1:
                head["agentic"] = self._agentic()
        else:
            head["schema_version"] = "hb-run-v2"
            head["model"] = self.model or self.dimensions.model or ""
            head["harnesses"] = list(self.legs)
            head["dataset"] = {
                "name": self.dataset_name or self.dimensions.dataset,
                "instances": self.dataset_instances or len({i.instance_id for i in self.instances}),
            }
            if self.dataset_source:
                head["dataset"]["source"] = self.dataset_source
        if self.profile:
            head["profile"] = self.profile
        if self.workers:
            head["workers"] = self.workers
        if self.seed is not None:
            head["seed"] = self.seed
        head["notes"] = self.notes
        head["dimensions"] = self.dimensions.as_dict()
        head["varied"] = list(self.varied)
        head["baseline"] = self.baseline
        return head

    def _agentic(self) -> dict:
        """The `agentic` tally of a single-model round, counted from its graded instances."""
        wall = sum(i.wall_s or 0.0 for i in self.instances)
        # GPU occupancy, not summed worker-time: `workers` trials run concurrently on the one
        # GPU, so the GPU is busy for the run's wall clock and each trial's wall time is charged
        # at its 1/workers share. Summing per-trial wall time would overbook gpu_hours by the
        # worker count (par=1 is unaffected: workers == 1).
        occupancy_s = wall / (self.workers or 1)
        tally = {
            "n_instances": len({i.instance_id for i in self.instances}),
            "resolved": sum(1 for i in self.instances if i.verdict.resolved),
            "unresolved": sum(1 for i in self.instances if i.verdict.state == Verdict.UNRESOLVED),
            "empty": sum(1 for i in self.instances if i.verdict.state == Verdict.EMPTY),
        }
        if wall:
            tally["gpu_hours"] = round(occupancy_s / 3600, 2)
            tally["resolved_per_gpu_h"] = round(tally["resolved"] / (occupancy_s / 3600), 2)
        tally["per_instance"] = [
            {
                "instance": i.instance_id,
                # the official-eval vocabulary: partial credit rides on `credit`, not on `result`
                "result": "resolved"
                if i.verdict.resolved
                else "empty"
                if i.verdict.state == Verdict.EMPTY
                else "unresolved",
                "credit": i.verdict.credit or None,
                "patch": bool(i.patch),
            }
            for i in self.instances
        ]
        return tally


#: the schema each lane's manifest is held to, by `dimensions.kind`
MANIFEST_SCHEMA = {"harness": "run_manifest.schema.json", "model": "modelrun.schema.json"}
REPO_ROOT = Path(__file__).resolve().parent.parent


class ManifestError(RuntimeError):
    """A record its own schema refuses. Nothing is written when this is raised."""


def validate_manifest(manifest: dict, schemas: Path | None = None) -> None:
    """Hold a manifest to its lane's schema before anything touches the disk."""
    try:
        from jsonschema import Draft7Validator
    except ImportError as exc:  # the writer states what it needs instead of writing blind
        raise ManifestError("jsonschema is required to write a run record") from exc
    name = MANIFEST_SCHEMA.get(manifest.get("kind"))
    if name is None:
        raise ManifestError(f"unknown bench lane {manifest.get('kind')!r}")
    path = (schemas or REPO_ROOT / "schemas") / name
    schema = json.loads(path.read_text(encoding="utf-8"))
    errors = sorted(Draft7Validator(schema).iter_errors(manifest), key=lambda e: list(e.path))
    if errors:
        detail = "; ".join(f"{'/'.join(map(str, e.path)) or '<root>'}: {e.message}" for e in errors[:6])
        raise ManifestError(f"{path.name} refuses {manifest.get('id')}: {detail}")


def leg_summary(record: RunRecord, leg: str) -> dict:
    """One leg's tally and grid, counted from its graded instances only.

    Cost is summed over instances where the run recorded it per instance, and otherwise taken
    from `leg_cost` — the backend's activity feed counts requests, not tasks, so a leg's token
    totals are a leg-level fact.
    """
    attempts = [i for i in record.instances if not i.leg or i.leg == leg]
    codes = {i.instance_id: VERDICT_CODE.get(i.verdict.state, "U") for i in attempts}
    wall = sum(i.wall_s or 0.0 for i in attempts)
    resolved = sum(1 for i in attempts if i.verdict.resolved)
    row = {
        "resolved": resolved,
        "unresolved": sum(1 for i in attempts if i.verdict.state == Verdict.UNRESOLVED),
        "empty": sum(1 for i in attempts if i.verdict.state == Verdict.EMPTY),
        "wall_s": round(wall, 1),
        "calls": sum(i.calls or 0 for i in attempts),
        "input_tokens": sum(i.input_tokens or 0 for i in attempts),
        "output_tokens": sum(i.output_tokens or 0 for i in attempts),
        "cache_tokens": sum(i.cache_tokens or 0 for i in attempts),
    }
    row.update({k: v for k, v in (record.leg_cost.get(leg) or {}).items() if v is not None})
    if wall:
        # occupancy-normalised like RunRecord._agentic: concurrent workers share the one GPU
        row["resolved_per_gpu_h"] = round(resolved / ((wall / (record.workers or 1)) / 3600), 2)
    row["per_instance"] = codes
    return row


def _discordant(grid: Mapping, a: str, b: str, instances: list[str]) -> int:
    """Instances `a` resolved that `b` did not — one half of a McNemar pair."""
    return sum(
        1
        for i in instances
        if grid[a]["per_instance"].get(i) == "R" and grid[b]["per_instance"].get(i) != "R"
    )


def results_doc(record: RunRecord) -> dict:
    """data/results.json: the per-leg grid the site and the McNemar pairs are built from.

    Pre-standard runs call this grid `harnesses`; a v2 run calls it `legs`, because a model
    round's legs are models. `site/build.py` reads either name.
    """
    legs = list(record.legs) or sorted({i.leg for i in record.instances if i.leg})
    grid = {leg: leg_summary(record, leg) for leg in legs}
    instances = sorted({i.instance_id for i in record.instances})
    return {
        "run_id": record.id,
        "legs": grid,
        "instances": instances,
        "mcnemar": {
            f"{a}|{b}": {
                "a_only": _discordant(grid, a, b, instances),
                "b_only": _discordant(grid, b, a, instances),
            }
            for a, b in itertools.combinations(legs, 2)
        },
    }


def write_run(
    record: RunRecord,
    *,
    versions: Mapping | None = None,
    windows: Mapping[str, Iterable[Mapping]] | None = None,
    out_root: Path | None = None,
    overwrite: bool = False,
) -> Path:
    """Write runs/<id>/ for a record: manifest, results grid, versions and windows.

    The manifest is validated against its lane's schema first, and every file is written into
    a staging sibling before anything is moved into place — a run directory either appears
    complete or not at all. Rewards reach it only through `record`, i.e. from the grading
    step; harness output is never read for success here.
    """
    manifest = record.to_manifest()
    validate_manifest(manifest)
    root = out_root or REPO_ROOT / "runs"
    root.mkdir(parents=True, exist_ok=True)
    target = root / record.id
    if target.exists() and not overwrite:
        raise ManifestError(f"{target} already exists — pass overwrite to rewrite a run")
    staging = root / f".staging-{record.id}-{os.getpid()}"
    staging.mkdir()
    try:
        data = staging / "data"
        data.mkdir()
        _dump(staging / "run.json", manifest)
        if record.dimensions.kind == "model":
            rows = []
            for leg in list(record.legs) or [record.id]:
                totals = leg_summary(record, leg)
                rows.append(
                    {
                        # a round that ran an agent is not a tuning leg: the site keeps it out of
                        # the speed cells, and its model identity rides on `tag`
                        "leg": "agent_phase" if record.instances else leg,
                        "tag": leg,
                        "in_tok": totals["input_tokens"] or None,
                        "out_tok": totals["output_tokens"] or None,
                        "pp": None,
                        "tps": None,
                        "draft": None,
                        "draft_acc": None,
                    }
                )
            _dump(data / "model_results.json", {"rows": rows})
        if record.dimensions.kind == "harness" or record.instances:
            _dump(data / "results.json", results_doc(record))
        if versions is not None:
            _dump(data / "versions.json", versions)
        for leg, rows in (windows or {}).items():
            with open(data / f"windows_{leg}.jsonl", "w", encoding="utf-8") as fh:
                for row in rows:
                    fh.write(json.dumps(row) + "\n")
        _publish(staging, target, overwrite)
    finally:
        shutil.rmtree(staging, ignore_errors=True)
    return target


def _dump(path: Path, payload) -> None:
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def _publish(staging: Path, target: Path, overwrite: bool) -> None:
    """Move a complete staging dir into place; an existing run is replaced only on request."""
    if not overwrite or not target.exists():
        os.replace(staging, target)
        return
    aside = target.with_name(f".superseded-{target.name}-{os.getpid()}")
    os.replace(target, aside)
    try:
        os.replace(staging, target)
    except OSError:
        os.replace(aside, target)  # put the old run back rather than leave the slot empty
        raise
    shutil.rmtree(aside, ignore_errors=True)
