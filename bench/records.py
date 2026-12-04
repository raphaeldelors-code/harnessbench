"""The canonical run record: typed records, the dimension model, and the comparability rule.

Everything the site compares is decided here, once. A run's experimental position is the
`dimensions` block; two runs are comparable on axis A iff they agree on every other dimension
(unknown counts as unequal), and `cohorts()` turns that rule into the groups the site renders.
"""

from __future__ import annotations

import dataclasses
import hashlib
import json
from collections.abc import Iterable, Mapping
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

#: the axis a dimension is displayed under
AXIS_LABEL = {
    "harness": "Harness",
    "model": "Model",
    "config_fingerprint": "Engine config",
    "dataset": "Dataset",
}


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

    def to_row(self) -> dict:
        return dataclasses.asdict(self)


@dataclasses.dataclass(frozen=True)
class InstanceRecord:
    """One task, one attempt: the verdict plus the cost of getting there."""

    instance_id: str
    verdict: Verdict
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


@dataclasses.dataclass(frozen=True)
class RunRecord:
    """A whole run: the manifest fields plus its legs and per-instance records."""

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

    def to_manifest(self) -> dict:
        manifest = {
            "schema_version": "hb-run-v2",
            "standard": STANDARD_V2,
            "kind": self.dimensions.kind,
            "id": self.id,
            "date": self.date,
            "model": self.model or self.dimensions.model or "",
            "hardware": self.dimensions.rig,
            "dimensions": self.dimensions.as_dict(),
            "varied": list(self.varied),
            "baseline": self.baseline,
            "harnesses": list(self.legs),
            "dataset": {
                "name": self.dataset_name or self.dimensions.dataset,
                "instances": self.dataset_instances or len(self.instances),
            },
        }
        if self.profile:
            manifest["profile"] = self.profile
        if self.dataset_source:
            manifest["dataset"]["source"] = self.dataset_source
        if self.workers:
            manifest["workers"] = self.workers
        if self.seed is not None:
            manifest["seed"] = self.seed
        if self.notes:
            manifest["notes"] = self.notes
        return manifest


def _get(rec: Any, name: str) -> Any:
    """Read a field from a RunRecord, a manifest dict or a site.json run entry."""
    if isinstance(rec, Mapping):
        dims = rec.get("dimensions") or {}
        if name in DIMENSIONS and name in dims:
            return dims[name]
        return rec.get(name)
    dims = getattr(rec, "dimensions", None)
    if dims is not None and name in DIMENSIONS:
        return getattr(dims, name, None)
    return getattr(rec, name, None)


def is_pinned(value: Any) -> bool:
    """A dimension a cohort may hold constant: a real value, not null/unknown/legacy.

    "none" is pinned on purpose — a speed-only round holds "no agent, no instances", which is
    a condition two speed-only rounds can share and a speed-only round can never share with
    a round that ran an agent.
    """
    return value is not None and str(value) not in (UNKNOWN, LEGACY, "")


def differs_in(a: Any, b: Any) -> list[str]:
    """Every dimension on which two records disagree — the reason a pair is not comparable."""
    return [d for d in DIMENSIONS if _get(a, d) != _get(b, d)]


def comparable(a: Any, b: Any, axis: str) -> bool:
    """The rule: equal on every dimension except the axis, and pinned on all of them.

    `kind` is never an axis — a harness-lane number and a model-lane number are never
    comparable, whatever else they share. Only standard-v2 records compare at all: a legacy
    run's dimensions were inferred from files that never measured them, so it can be read
    next to another legacy run but never put in a controlled comparison with one.
    """
    if axis not in AXES:
        return False
    if _get(a, "standard") != STANDARD_V2 or _get(b, "standard") != STANDARD_V2:
        return False
    if _get(a, "kind") != _get(b, "kind"):
        return False
    for dim in DIMENSIONS:
        if dim in (axis, "kind"):
            continue
        if not is_pinned(_get(a, dim)) or not is_pinned(_get(b, dim)):
            return False
        if _get(a, dim) != _get(b, dim):
            return False
    return True


def _members(runs: list[Any], axis: str) -> list[dict]:
    """The things being compared: a run that varies the axis contributes its legs, one that
    pins it contributes itself."""
    out: list[dict] = []
    for run in runs:
        run_id = _get(run, "id")
        legs = _get(run, "legs") or ()
        if axis in (_get(run, "varied") or ()) and legs:
            out.extend({"run": run_id, "label": str(leg)} for leg in legs)
        else:
            value = _get(run, axis)
            if is_pinned(value):
                out.append({"run": run_id, "label": str(value)})
    seen: list[dict] = []
    for member in out:
        if not any(m["label"] == member["label"] for m in seen):
            seen.append(member)
    return seen


def cohort_id(axis: str, held: Mapping[str, Any]) -> str:
    parts = [f"{d}={held[d]}" for d in DIMENSIONS if d not in (axis, "kind")]
    return f"{axis}:" + ":".join(parts)


def cohorts(runs: list[Any]) -> list[dict]:
    """Group standard-v2 runs into cohorts of records that are mutually comparable.

    A cohort is one axis plus one setting of every other dimension; its members are the
    legs/runs that differ only on that axis. Legacy runs never reach this function.
    """
    standard = [r for r in runs if _get(r, "standard") == STANDARD_V2]
    out: list[dict] = []
    for axis in AXES:
        groups: dict[tuple, list[Any]] = {}
        for run in standard:
            key = tuple(str(_get(run, d)) for d in DIMENSIONS if d != axis)
            groups.setdefault(key, []).append(run)
        for members in groups.values():
            held = {d: _get(members[0], d) for d in DIMENSIONS if d not in (axis, "kind")}
            if not all(is_pinned(v) for v in held.values()):
                continue
            entries = _members(members, axis)
            if len(entries) < 2:
                continue
            out.append(
                {
                    "id": cohort_id(axis, held),
                    "axis": axis,
                    "kind": _get(members[0], "kind"),
                    "held": held,
                    "runs": [m["id"] if isinstance(m, Mapping) else getattr(m, "id", None) for m in members],
                    "members": entries,
                }
            )
    out.sort(key=lambda c: (c["axis"], c["id"]))
    return out


def uncohorted(runs: list[Any], groups: list[dict]) -> list[dict]:
    """Standard runs that joined no cohort, so the site can say why they sit alone."""
    inside = {run for cohort in groups for run in cohort["runs"]}
    out = []
    for run in runs:
        if _get(run, "standard") != STANDARD_V2 or _get(run, "id") in inside:
            continue
        out.append({"id": _get(run, "id"), "kind": _get(run, "kind"), "dimensions": _dims_of(run)})
    return out


def _dims_of(run: Any) -> dict:
    return {d: _get(run, d) for d in DIMENSIONS}
