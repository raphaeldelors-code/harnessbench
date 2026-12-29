"""Schema-legal regression fixtures for outcomes, intervals, and comparability."""

from __future__ import annotations

import json

from smoke_charts import small_sample_ci
from smoke_helpers import ROOT

try:
    from jsonschema import Draft7Validator
except ImportError:  # The Playwright venv does not need schema validation at runtime.
    Draft7Validator = None


CASES = {
    "perfect": {"x": 1, "n": 1, "unresolved": 0, "empty": 0, "partial": 0},
    "empty": {"x": 0, "n": 2, "unresolved": 0, "empty": 2, "partial": 0},
    "unresolved": {"x": 0, "n": 4, "unresolved": 4, "empty": 0, "partial": 0},
    "mixed": {"x": 1, "n": 4, "unresolved": 3, "empty": 0, "partial": 0},
    "partial": {
        "x": 1,
        "n": 4,
        "unresolved": 1,
        "empty": 1,
        "partial": 1,
        "model": {"unresolved": 2, "empty": 1, "partial": 0},
    },
    "large": {"x": 1, "n": 41, "unresolved": 40, "empty": 0, "partial": 0},
}


def _values(case: dict, lane: str) -> dict:
    values = {key: case[key] for key in ("x", "n", "unresolved", "empty", "partial")}
    if lane == "agentic":
        values.update(case.get("model", {}))
    return values


def _specs(values: dict) -> list[tuple[str, str]]:
    x, n = values["x"], values["n"]
    unresolved = values["unresolved"]
    empty = values["empty"]
    partial = values["partial"] or 0
    specs = []
    for index in range(n):
        if index < x:
            code = "R"
        elif index < x + partial:
            code = "P"
        elif index < x + partial + empty:
            code = "E"
        else:
            code = "U"
        specs.append((f"fixture-{index + 1}", code))
    for code, expected in (("R", x), ("P", partial), ("E", empty), ("U", unresolved)):
        assert len([c for _, c in specs if c == code]) == expected
    return specs


def _dimensions(kind: str, model: str, dataset: str = "fixture-dataset") -> dict:
    return {
        "kind": kind,
        "harness": "agent",
        "model": model,
        "config_fingerprint": "fixture-config",
        "dataset": dataset,
        "instance_set": "fixture-set",
        "rig": "bench-rig-01",
    }


def _site(runs: list[dict] | None = None, model_runs: list[dict] | None = None) -> dict:
    return {
        "generated": "2026-12-01T00:00:00Z",
        "generations": [{"id": "bench-rig-01", "generation": 1, "effective_from": "2026-01-01"}],
        "runs": runs or [],
        "model_runs": model_runs or [],
        "models": [],
        "cohorts": [],
        "uncohorted": [],
    }


def _harness_run(name: str, values: dict) -> dict:
    specs = _specs(values)
    ids = [instance for instance, _ in specs]
    per_instance = dict(specs)
    stats = {
        "resolved": values["x"],
        "unresolved": values["unresolved"],
        "empty": values["empty"],
        "wall_s": 10,
        "resolved_per_gpu_h": 1,
        "per_instance": per_instance,
    }
    if values["partial"]:
        stats["partial"] = values["partial"]
    return {
        "id": f"harness-{name}",
        "kind": "harness",
        "date": "2026-12-01",
        "model": "fixture-model",
        "standard": "v2",
        "n_instances": values["n"],
        "instances": ids,
        "legs": ["agent"],
        "harnesses": {"agent": stats},
        "dimensions": _dimensions("harness", "fixture-model"),
        "mcnemar": {"fixture": 0},
        "windows": {"agent": []},
        "versions": {},
    }


def _model_run(name: str, values: dict) -> dict:
    specs = _specs(values)
    result = {"R": "resolved", "P": "unresolved", "E": "empty", "U": "unresolved"}
    per_instance = [
        {
            "instance": instance,
            "result": result[code],
            "steps": 1,
            "patch": code == "R",
        }
        for instance, code in specs
    ]
    return {
        "id": f"m-2026-12-01-{name}",
        "kind": "model",
        "title": name,
        "date": "2026-12-01",
        "model": {"slug": "fixture-model", "quant": "q4", "family": "fixture"},
        "dimensions": _dimensions("model", "fixture-model"),
        "standard": "v2",
        "engine": "fixture-engine",
        "verdict": "PASS",
        "hardware": "bench-rig-01",
        "legs": ["agent_phase"],
        "rows": [{"leg": "agent_phase", "tag": "R", "pp": 1, "tps": 1}],
        "cells": [],
        "agentic": {
            "n_instances": values["n"],
            "resolved": values["x"],
            "unresolved": values["unresolved"],
            "empty": values["empty"],
            "per_instance": per_instance,
        },
    }


def build_status_fixtures() -> dict:
    fixtures = {"agentic": {}, "harness": {}}
    for name, case in CASES.items():
        fixtures["agentic"][name] = _site(model_runs=[_model_run(name, _values(case, "agentic"))])
        fixtures["harness"][name] = _site(runs=[_harness_run(name, _values(case, "harness"))])
    return fixtures


def build_comparability_fixture() -> dict:
    values = _values(CASES["perfect"], "harness")
    runs = []
    for suffix, dataset, cap, wall in (("a", "dataset-a", 10, 5), ("b", "dataset-b", 20, 15)):
        run = _harness_run(f"comparability-{suffix}", values)
        run["model"] = f"fixture-model-{suffix}"
        run["dimensions"] = _dimensions("harness", run["model"], dataset)
        run["dimensions"].update(
            {
                "config_fingerprint": f"fixture-config-{suffix}",
                "instance_set": f"fixture-set-{suffix}",
                "rig": f"bench-rig-0{suffix == 'b'}",
            }
        )
        run["versions"] = {
            "per_instance_timeout_s": cap,
            "engine": f"engine-{suffix}",
            "model_args": f"serving-{suffix}",
            "harness_versions": {"agent": f"fixture-{suffix}"},
        }
        run["windows"] = {"agent": [{"inst": "fixture-1", "wall_s": wall}]}
        run["harnesses"]["agent"]["wall_s"] = wall
        runs.append(run)
    return _site(runs=runs)


def schema_errors(sites: dict[str, dict]) -> list[str]:
    if Draft7Validator is None:
        return []
    schema = json.loads((ROOT / "schemas" / "site.schema.json").read_text())
    errors = []
    for name, site in sites.items():
        for error in Draft7Validator(schema).iter_errors(site):
            path = "/".join(map(str, error.path)) or "<root>"
            errors.append(f"fixture-schema/{name}/{path}: {error.message}")
    return errors


def _expected_emoji(values: dict) -> str:
    x, n = values["x"], values["n"]
    unresolved = values["unresolved"]
    empty = values["empty"]
    partial = values["partial"] or 0
    if x is None or not n:
        return "📭"
    if empty == n and not unresolved and not partial:
        return "⚠️"
    if x == 0 and unresolved == n and not empty and not partial:
        return "❌"
    if partial > 0 or empty > 0 or unresolved > 0 or x != n:
        return "⚠️"
    return "✅"


def _check_ci(where: str, text: str, expected: str | None, errors: list[str]) -> None:
    if expected is None:
        if "small sample" in text:
            errors.append(f"{where}: unexpected small-sample disclosure for n > 40")
    elif expected not in text:
        errors.append(f"{where}: missing exact disclosure {expected!r}")


def check_status_fixtures(page, label: str, errors: list[str]) -> None:
    fixtures = build_status_fixtures()
    sites = {
        f"{lane}/{name}": site for lane in ("agentic", "harness") for name, site in fixtures[lane].items()
    }
    errors.extend(schema_errors(sites))
    rendered = page.evaluate(
        """async (fixtures) => {
            const [{modelRoundCard, modelDetail}, {renderRuns}, {renderResults}, {outcomeEmoji}] = await Promise.all([
                import('./app/runmodels.js'), import('./app/runsview.js'),
                import('./app/results.js'), import('./app/ui.js')
            ]);
            const make = () => document.createElement('div');
            const receipt = (el) => ({
                text: el?.textContent || '',
                emoji: el?.querySelector('.rcard__em')?.textContent || ''
            });
            const detailView = (run, harness) => {
                const mount = make();
                if (harness) renderRuns(mount, {site: run.site, id: run.run.id});
                else modelDetail(mount, run.run);
                return {
                    text: mount.textContent,
                    stats: [...mount.querySelectorAll('.rstat')].map((stat) => ({
                        emoji: stat.querySelector('.rstat__em')?.textContent || '',
                        text: stat.textContent
                    }))
                };
            };
            const output = {agentic: {}, harness: {}, helper: {
                missing: outcomeEmoji(null, 4),
                unresolved: outcomeEmoji(0, 4, {unresolved: 4}),
                empty: outcomeEmoji(0, 2, {empty: 2}),
                mixed: outcomeEmoji(1, 4, {unresolved: 3}),
                partial: outcomeEmoji(1, 4, {partial: 1}),
                large: outcomeEmoji(1, 41, {unresolved: 40})
            }};
            for (const lane of ['agentic', 'harness']) {
                for (const [name, site] of Object.entries(fixtures[lane])) {
                    const run = lane === 'agentic' ? site.model_runs[0] : site.runs[0];
                    if (lane === 'agentic') {
                        output.agentic[name] = {
                            receipt: receipt(modelRoundCard(run)),
                            detail: detailView({run}, false)
                        };
                    } else {
                        const archive = make();
                        renderRuns(archive, {site});
                        const results = make();
                        renderResults(results, {site});
                        output.harness[name] = {
                            receipt: receipt(archive.querySelector('.rcard')),
                            detail: detailView({run, site}, true),
                            results: {
                                hero: results.querySelector('.hero')?.textContent || '',
                                heroEmoji: results.querySelector('.hero__pct')?.textContent.trim().split(/\\s+/)[0] || '',
                                cards: [...results.querySelectorAll('.scard')].map((card) => ({
                                    text: card.textContent,
                                    emoji: card.querySelector('.scard__result span')?.textContent || ''
                                })),
                                table: results.querySelector('#leaderboard')?.textContent || ''
                            }
                        };
                    }
                }
            }
            return output;
        }""",
        fixtures,
    )
    where = f"{label}/status-and-interval-fixtures"
    expected_helper = {
        "missing": "📭",
        "unresolved": "❌",
        "empty": "⚠️",
        "mixed": "⚠️",
        "partial": "⚠️",
        "large": "⚠️",
    }
    if rendered["helper"] != expected_helper:
        errors.append(f"{where}/helper: inconsistent shared outcome mapping {rendered['helper']!r}")
    for name, case in CASES.items():
        expected_ci = small_sample_ci(case["x"], case["n"])
        for lane in ("agentic", "harness"):
            values = _values(case, lane)
            expected_emoji = _expected_emoji(values)
            view = rendered[lane][name]
            receipt = view["receipt"]
            if receipt["emoji"] != expected_emoji:
                errors.append(
                    f"{where}/{lane}/{name}: receipt emoji {receipt['emoji']!r}, expected {expected_emoji!r}"
                )
            if "🏆" in receipt["text"]:
                errors.append(f"{where}/{lane}/{name}: trophy implies a ranking that does not exist")
            _check_ci(f"{where}/{lane}/{name}/receipt", receipt["text"], expected_ci, errors)
            _check_ci(f"{where}/{lane}/{name}/detail", view["detail"]["text"], expected_ci, errors)
            stats = view["detail"]["stats"]
            if stats and stats[0]["emoji"] != expected_emoji:
                errors.append(
                    f"{where}/{lane}/{name}/detail: resolved emoji {stats[0]['emoji']!r}, "
                    f"expected {expected_emoji!r}"
                )
            if lane == "agentic" and len(stats) > 2:
                if values["unresolved"] == 0 and stats[1]["emoji"] == "❌":
                    errors.append(f"{where}/{lane}/{name}/detail: zero unresolved is marked unresolved")
                if values["empty"] == 0 and stats[2]["emoji"] == "⚠️":
                    errors.append(f"{where}/{lane}/{name}/detail: zero empty is marked as a caveat")
        results = rendered["harness"][name]["results"]
        if results["heroEmoji"] != expected_emoji:
            errors.append(
                f"{where}/harness/{name}/results/hero: emoji {results['heroEmoji']!r}, "
                f"expected {expected_emoji!r}"
            )
        for area in ("hero", "table"):
            _check_ci(f"{where}/harness/{name}/results/{area}", results[area], expected_ci, errors)
        for index, card in enumerate(results["cards"]):
            if card["emoji"] != expected_emoji:
                errors.append(
                    f"{where}/harness/{name}/results/card{index}: emoji {card['emoji']!r}, "
                    f"expected {expected_emoji!r}"
                )
            _check_ci(f"{where}/harness/{name}/results/card{index}", card["text"], expected_ci, errors)


def check_comparability_fixtures(page, label: str, errors: list[str]) -> None:
    fixture = build_comparability_fixture()
    errors.extend(schema_errors({"comparability": fixture}))
    rendered = page.evaluate(
        """async (site) => {
            const {renderResults} = await import('./app/results.js');
            const {rowsOf, comparabilityGroups} = await import('./app/resultrows.js');
            const mount = document.createElement('div');
            renderResults(mount, {site});
            const base = rowsOf(site)[0];
            const withEngine = {...base, run: {...base.run, versions: {...base.run.versions, engine: 'engine-b'}}};
            const withServing = {...base, run: {...base.run, versions: {...base.run.versions, model_args: 'serving-b'}}};
            const canvases = [...mount.querySelectorAll('canvas')].filter((canvas) =>
                (canvas.getAttribute('aria-label') || '').startsWith('Wall time per task'));
            return {
                canvasLabels: canvases.map((canvas) => canvas.getAttribute('aria-label') || ''),
                tableRows: [...mount.querySelectorAll('#leaderboard table.tbl')].map((table) =>
                    [...table.querySelectorAll('tbody tr')].map((row) => row.dataset.runId || '')),
                evidenceGroups: mount.querySelectorAll('.evidence-groups .comparability-group').length,
                noteTexts: [...mount.querySelectorAll('.comparability-note')].map((note) => note.textContent || ''),
                engineGroups: comparabilityGroups([base, withEngine]).length,
                servingGroups: comparabilityGroups([base, withServing]).length
            };
        }""",
        fixture,
    )
    where = f"{label}/comparability-fixtures"
    if len(rendered["canvasLabels"]) != 2:
        errors.append(f"{where}: expected two separate wall charts, found {len(rendered['canvasLabels'])}")
    if len(rendered["tableRows"]) != 2:
        errors.append(f"{where}: expected two separate numbers tables, found {len(rendered['tableRows'])}")
    if rendered["evidenceGroups"] != 2:
        errors.append(f"{where}: expected two separate evidence groups, found {rendered['evidenceGroups']}")
    if len(rendered["noteTexts"]) < 6:
        errors.append(f"{where}: missing per-group comparability notes ({len(rendered['noteTexts'])})")
    for key in ("engineGroups", "servingGroups"):
        if rendered[key] != 2:
            errors.append(f"{where}: {key} should isolate a one-dimension difference, found {rendered[key]}")
    for index, rows in enumerate(rendered["tableRows"]):
        if len(rows) != 1:
            errors.append(f"{where}/table{index}: incompatible rows share a table: {rows!r}")
    labels = rendered["canvasLabels"]
    if any("fixture-model-a" in text and "fixture-model-b" in text for text in labels):
        errors.append(f"{where}: a wall chart mixes incompatible models: {labels!r}")
    if not any("fixture-model-a" in text for text in labels) or not any(
        "fixture-model-b" in text for text in labels
    ):
        errors.append(f"{where}: wall charts do not cover both comparison groups: {labels!r}")
    if any("only one harness row is published" in note for note in rendered["noteTexts"]):
        errors.append(f"{where}: singleton note hides the other recorded rows")
    if not any(
        "per-pair blockers" in note and "dataset" in note and "harness" in note
        for note in rendered["noteTexts"]
    ):
        errors.append(f"{where}: singleton notes lack concrete per-pair blockers")
