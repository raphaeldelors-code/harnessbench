"""The comparability rule: which runs may be put in one chart, and the cohorts that follow."""

from __future__ import annotations

import json
from collections.abc import Mapping
from pathlib import Path
from typing import Any

from bench import records
from bench.records import AXES, DIMENSIONS, LEGACY, STANDARD_V2, UNKNOWN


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
        out.append({"id": _get(run, "id"), "kind": _get(run, "kind"), "dimensions": dims_of(run)})
    return out


def dims_of(run: Any) -> dict:
    return {d: _get(run, d) for d in DIMENSIONS}


def load_run(run_id: str) -> dict:
    """A run's manifest, by run id or by path to it — what `hb compare` puts side by side."""
    path = Path(run_id)
    if path.is_dir():
        path = path / "run.json"
    if not path.is_file():
        path = records.REPO_ROOT / "runs" / run_id / "run.json"
    if not path.is_file():
        raise FileNotFoundError(f"no run manifest for {run_id!r} — is it a run id under runs/?")
    return json.loads(path.read_text(encoding="utf-8"))


def compare_report(a: dict, b: dict) -> str:
    """Why two runs may or may not be put in one chart, stated dimension by dimension.

    This is `comparable()` read out loud: the held dimensions are the point of the answer,
    because a controlled comparison is only the difference that is left.
    """
    lines = [f"{_get(a, 'id')}  vs  {_get(b, 'id')}", ""]
    width = max(len(d) for d in DIMENSIONS)
    for dim in DIMENSIONS:
        va, vb = _get(a, dim), _get(b, dim)
        lines.append(f"  {dim:<{width}}  {str(va):<24} {'=' if va == vb else '≠'}  {vb}")
    lines.append("")
    axes = [axis for axis in AXES if comparable(a, b, axis)]
    if axes:
        lines.append(f"COMPARABLE — axis: {', '.join(axes)}; every other dimension is held constant.")
        if not differs_in(a, b):
            lines.append(
                "They agree on every dimension, so nothing varies between them: no question answered."
            )
        return "\n".join(lines)
    reasons = []
    if _get(a, "standard") != STANDARD_V2 or _get(b, "standard") != STANDARD_V2:
        reasons.append(
            "not standard v2 — a pre-standard run's dimensions were inferred, so it never enters a controlled comparison"
        )
    if _get(a, "kind") != _get(b, "kind"):
        reasons.append(
            "different bench lanes — a harness-lane number and a model-lane number are never comparable"
        )
    if differs_in(a, b):
        reasons.append(f"differs in: {', '.join(differs_in(a, b))}")
    unpinned = [d for d in DIMENSIONS if not (is_pinned(_get(a, d)) and is_pinned(_get(b, d)))]
    if unpinned:
        reasons.append(f"not pinned on: {', '.join(unpinned)}")
    lines.append("NOT COMPARABLE — " + ("; ".join(reasons) or "no axis separates them"))
    return "\n".join(lines)
