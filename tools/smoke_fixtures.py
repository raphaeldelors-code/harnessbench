"""Detached renderer fixtures for empty, partial, and unsupported lane shapes."""

from __future__ import annotations

from smoke_charts import NOT_RECORDED
from smoke_helpers import error_errors

EMPTY_WORDING = {
    "runlist": "No runs yet — the site fills itself after the first bench.",
    "laneRuns": "No harness task runs yet — Results will show harness evidence after the first bench.",
    "laneModelRuns": "No model task or throughput runs yet — Runs will show model evidence after the first model bench.",
    "round": "No model summaries were recorded in this build.",
    "cohorts": "No comparable set in this build.",
    "uncohorted": "No comparable set in this build; no uncohorted runs were generated.",
    "rig": "Rig history was not recorded",
    "resultsEmpty": "No benchmark cohorts are available in the loaded data.",
    "speedEmpty": "No ctx-sweep model runs are recorded in the loaded data.",
}
LINKED_EMPTY = {"runlist", "round", "cohorts", "uncohorted", "rig"}


def palette_errors(page, label, palette):
    """Exercise all line palette entries on a temporary canvas and restore prototypes."""
    state = page.evaluate(
        """async (tokens) => {
            const {lineChart} = await import('./app/charts.js');
            const host = document.createElement('div');
            host.style.cssText = 'position:fixed;left:-10000px;top:0;width:400px';
            document.body.append(host);
            const used = new Set();
            const normalize = value => {
                const probe = document.createElement('span');
                probe.style.color = value;
                document.body.append(probe);
                const color = getComputedStyle(probe).color;
                probe.remove();
                return color;
            };
            const proto = CanvasRenderingContext2D.prototype;
            const stroke = proto.stroke, fill = proto.fill;
            proto.stroke = function (...args) {
                used.add(normalize(this.strokeStyle));
                return stroke.apply(this, args);
            };
            proto.fill = function (...args) {
                used.add(normalize(this.fillStyle));
                return fill.apply(this, args);
            };
            try {
                lineChart(host, {
                    ariaLabel: 'Field ledger palette fixture', xs: ['a', 'b'],
                    series: tokens.map((token, i) => ({
                        label: token, values: [i + 1, tokens.length - i]
                    }))
                });
            } finally {
                proto.stroke = stroke;
                proto.fill = fill;
            }
            const root = getComputedStyle(document.documentElement);
            const expected = tokens.map(token => normalize(root.getPropertyValue(token).trim()));
            const swatches = [...host.querySelectorAll('.chart-leg .sw')];
            const swatchErrors = swatches.map((sw, i) => {
                const actual = normalize(getComputedStyle(sw).backgroundColor);
                return actual === expected[i] ? null :
                    `swatch ${i} is ${actual}, expected ${expected[i]} from ${tokens[i]}`;
            }).filter(Boolean);
            if (swatches.length !== tokens.length)
                swatchErrors.push(`expected ${tokens.length} swatches, found ${swatches.length}`);
            host.remove();
            return {
                missing: tokens.filter((token, i) => !used.has(expected[i])),
                swatchErrors
            };
        }""",
        palette,
    )
    where = f"{label}/palette-renderer"
    errors = [f"{where}: line renderer did not draw with {token}" for token in state["missing"]]
    errors += [f"{where}: {issue}" for issue in state["swatchErrors"]]
    return errors


def check_empty_renderers(page, label, errors, palette=None):
    """Exercise schema-legal detached DOM without changing the fetched snapshot."""
    states = page.evaluate(
        """async () => {
            const [{renderRuns}, {renderMethod}, {renderResults}, {modelDetail, modelRoundCard}] =
                await Promise.all([
                    import('./app/runsview.js'), import('./app/method.js'),
                    import('./app/results.js'), import('./app/runmodels.js')
                ]);
            const make = () => document.createElement('div');
            const count = (root, selector) => root.querySelectorAll(selector).length;
            const state = (root, selector) => {
                const el = root.querySelector(selector);
                if (!el) return null;
                return {
                    text: el.querySelector('.empty__text')?.textContent || el.textContent || '',
                    href: el.querySelector('a')?.getAttribute('href') || null
                };
            };
            const emptySite = {runs: [], model_runs: [], models: [], cohorts: [], uncohorted: [], generations: []};
            const runs = make(), method = make(), results = make();
            renderRuns(runs, {site: emptySite});
            renderMethod(method, {site: emptySite});
            renderResults(results, {site: emptySite});
            const emptyStates = {
                runlist: state(runs, '#runlist .empty'),
                laneRuns: state(runs, '[data-lane-empty="runs"]'),
                laneModelRuns: state(runs, '[data-lane-empty="model_runs"]'),
                round: state(runs, '#round-index-empty.empty'),
                cohorts: state(runs, '#cohort-empty.empty'),
                uncohorted: state(runs, '#uncohorted-empty.empty'),
                rig: state(method, '#rig-history .empty'),
                resultsEmpty: state(results, '.empty'),
                speedEmpty: state(results, '.speed-section .empty')
            };
            const harness = {
                id: 'fixture-harness', date: '2026-12-01', model: 'fixture-model', n_instances: 1,
                legs: [''], harnesses: {'': {resolved: 1, per_instance: {task: 'R'}}},
                instances: ['task'], dimensions: {dataset: 'fixture', harness: 'fixture'},
                windows: {'': [{inst: 'task', wall_s: 12}]}, versions: {}
            };
            const agentic = {
                id: 'fixture-agentic', title: 'Fixture agentic', date: '2026-12-02',
                model: {slug: 'fixture-model'}, dimensions: {dataset: 'fixture'},
                agentic: {resolved: 1, n_instances: 1, unresolved: 0, empty: 0,
                    per_instance: [{instance: 'task', result: 'R', steps: 2, patch: true, credit: 1}]},
                rows: [{leg: 'agent_phase', tag: 'R', in_tok: 1, out_tok: 2, pp: 3, tps: 4}], cells: []
            };
            const speedNull = {
                id: 'fixture-speed-null', title: 'Fixture speed null', rows: null,
                dimensions: {dataset: 'ctx-sweep'}, model: {slug: 'fixture-speed'}
            };
            const unsupported = {
                id: 'fixture-unsupported', title: 'Fixture unsupported',
                agentic: {perf: {requests: 12}}, rows: null
            };
            const partialSites = [
                {name: 'harness-only', site: {runs: [harness], model_runs: [], models: [], cohorts: [], uncohorted: [], generations: []}},
                {name: 'model-only', site: {runs: [], model_runs: [agentic, speedNull, unsupported], models: [], cohorts: [], uncohorted: [], generations: []}},
                {name: 'indexes-only', site: {runs: [], model_runs: [], generations: [],
                    models: [{slug: 'fixture-model-summary', n_runs: 0, verdicts: []}],
                    cohorts: [{id: 'fixture-cohort', kind: 'run', axis: 'model', held: {rig: 'fixture-rig'}}],
                    uncohorted: [{id: 'fixture-harness', dimensions: {rig: 'fixture-rig'}}]}}
            ];
            const partial = partialSites.map(({name, site}) => {
                const mount = make(); renderRuns(mount, {site});
                return {
                    name, text: mount.textContent || '',
                    receipts: [...mount.querySelectorAll('#runlist .rcard')].map(el => el.dataset.runId || ''),
                    modelIds: [...mount.querySelectorAll('[data-model-summary]')].map(el => el.dataset.modelSummary || ''),
                    cohortIds: [...mount.querySelectorAll('[data-cohort-id]')].map(el => el.dataset.cohortId || ''),
                    uncohortedIds: [...mount.querySelectorAll('[data-uncohorted-id]')].map(el => el.dataset.uncohortedId || ''),
                    laneEmpty: [...mount.querySelectorAll('[data-lane-empty]')].map(el => el.dataset.laneEmpty),
                    roundEmpty: count(mount, '#round-index-empty.empty'),
                    cohortEmpty: count(mount, '#cohort-empty.empty'),
                    uncohortedEmpty: count(mount, '#uncohorted-empty.empty')
                };
            });
            const modelOnly = make();
            renderResults(modelOnly, {site: {runs: [], model_runs: [agentic, speedNull, unsupported],
                models: [{slug: 'fixture-model-summary'}], cohorts: [], uncohorted: [], generations: []}});
            const zeroAgentic = {
                id: 'zero-agentic', agentic: {resolved: 0, n_instances: 1}, rows: [
                    {leg: 'empty', tag: 'R', in_tok: 10, out_tok: 20, pp: 30, tps: 40}
                ], evidence: ['#fixture-evidence']
            };
            const fixtures = [
                {id: 'empty-agentic', agentic: {}, rows: []},
                {id: 'telemetry-agentic', agentic: {perf: {requests: 12}}, rows: [], evidence: ['#fixture-evidence']},
                {id: 'empty-instances-agentic', agentic: {per_instance: []}, rows: []},
                {id: 'unsupported-rows', agentic: {perf: {requests: 12}}, rows: [{leg: 'agent_phase', tag: 'R'}]},
                {id: 'instances-agentic', agentic: {per_instance: [
                    {instance: 'task', result: 'R', steps: 2, patch: true, credit: 1}
                ]}, rows: []},
                zeroAgentic,
                {id: 'null-speed', dimensions: {dataset: 'ctx-sweep'}, rows: null},
                {id: 'empty-speed', dimensions: {dataset: 'ctx-sweep'}, rows: []}
            ];
            const shapes = fixtures.map(run => {
                const mount = make(); modelDetail(mount, run);
                const receipt = modelRoundCard(run);
                return {
                    id: run.id, text: mount.textContent || '', receipt: receipt.textContent || '',
                    canvases: [...mount.querySelectorAll('canvas')].map(c => c.getAttribute('aria-label') || ''),
                    evidenceHrefs: [...mount.querySelectorAll('.evidence a')].map(a => a.getAttribute('href') || ''),
                    evidenceText: mount.querySelector('.evidence')?.textContent || ''
                };
            });
            return {
                emptyStates, partial,
                modelOnly: {
                    text: modelOnly.textContent || '',
                    ids: [...modelOnly.querySelectorAll('[data-run-id]')].map(el => el.dataset.runId || ''),
                    hrefs: [...modelOnly.querySelectorAll('a')].map(a => a.getAttribute('href') || '')
                },
                shapes,
                markers: {
                    resultsTypeIndex: count(results, '.benchmark-type-index'),
                    resultsCohortIndex: count(results, '.benchmark-cohort-index'),
                    resultsSummary: count(results, '.benchmark-global-summary'),
                    speedEmpty: count(results, '.speed-section .empty'),
                    runsList: count(runs, '#runlist .empty a[href="#/method"]'),
                    harness: count(runs, '[data-lane-empty="runs"]'),
                    modelRuns: count(runs, '[data-lane-empty="model_runs"]'),
                    round: count(runs, '#round-index-empty.empty'),
                    cohorts: count(runs, '#cohort-empty.empty'),
                    uncohorted: count(runs, '#uncohorted-empty.empty'),
                    rig: count(method, '#rig-history .empty a[href="#/method"]')
                }
            };
        }"""
    )
    where = f"{label}/empty-renderers"
    empty = states["emptyStates"]
    for key, expected in EMPTY_WORDING.items():
        actual = empty.get(key)
        if actual is None or actual["text"] != expected:
            errors.append(f"{where}: {key} empty wording {actual!r}, expected {expected!r}")
        if key in LINKED_EMPTY and (actual is None or actual["href"] != "#/method"):
            errors.append(f"{where}: {key} empty state lacks its #/method link")
    for marker, count in states["markers"].items():
        if count != 1:
            errors.append(f"{where}: empty marker {marker} occurs {count} times, expected once")

    partial = {item["name"]: item for item in states["partial"]}
    harness_only = partial["harness-only"]
    if "fixture-harness" not in harness_only["text"] or "fixture-agentic" in harness_only["text"]:
        errors.append(f"{where}/harness-only: harness and model lanes were not isolated")
    if harness_only["laneEmpty"] != ["model_runs"]:
        errors.append(f"{where}/harness-only: wrong empty lane markers {harness_only['laneEmpty']!r}")
    for phrase in (
        "No agentic outcome block was recorded in this build.",
        "No fast-perf throughput rounds yet",
    ):
        if phrase not in harness_only["text"]:
            errors.append(f"{where}/harness-only: missing measurement empty phrase {phrase!r}")
    model_only = partial["model-only"]
    if any(
        run_id not in model_only["text"]
        for run_id in ("fixture-agentic", "fixture-speed-null", "fixture-unsupported")
    ):
        errors.append(f"{where}/model-only: a model-lane receipt was omitted")
    if "fixture-harness" in model_only["text"] or model_only["laneEmpty"] != ["runs"]:
        errors.append(f"{where}/model-only: harness empty/receipt state is incorrect")
    if "No agentic outcome block was recorded in this build." in model_only["text"]:
        errors.append(f"{where}/model-only: outcome-bearing agentic lane has a false empty state")
    if "No fast-perf throughput rounds yet" in model_only["text"]:
        errors.append(f"{where}/model-only: null ctx-sweep lane has a false empty state")
    indexes = partial["indexes-only"]
    if indexes["modelIds"] != ["fixture-model-summary"] or indexes["cohortIds"] != ["fixture-cohort"]:
        errors.append(f"{where}/indexes-only: a non-empty generated index was omitted")
    if indexes["uncohortedIds"] != ["fixture-harness"] or "fixture-harness" not in indexes["text"]:
        errors.append(f"{where}/indexes-only: a non-empty uncohorted lane was omitted")
    if indexes["laneEmpty"] != ["runs", "model_runs"] or any(
        indexes[key] for key in ("roundEmpty", "cohortEmpty", "uncohortedEmpty")
    ):
        errors.append(f"{where}/indexes-only: non-empty indexes have false empty states")

    model_results = states["modelOnly"]
    for phrase in ("Global:", "fixture-speed-null", "No context-depth rows recorded.", "Context depth"):
        if phrase not in model_results["text"]:
            errors.append(f"{where}/model-only-results: missing v5 speed/global contract phrase {phrase!r}")
    for phrase in ("fixture-agentic", "fixture-unsupported"):
        if phrase in model_results["text"] or any(phrase in href for href in model_results["hrefs"]):
            errors.append(
                f"{where}/model-only-results: non-speed model content leaked into speed cards: {phrase!r}"
            )
    if model_results["ids"] != ["fixture-speed-null"]:
        errors.append(
            f"{where}/model-only-results: expected only the ctx-sweep card, found {model_results['ids']!r}"
        )
    if "#/runs/fixture-speed-null" not in model_results["hrefs"]:
        errors.append(f"{where}/model-only-results: speed card lost its run-evidence link")

    shapes = {shape["id"]: shape for shape in states["shapes"]}
    for shape_id in ("empty-agentic", "telemetry-agentic", "empty-instances-agentic", "unsupported-rows"):
        shape = shapes[shape_id]
        shape_where = f"{where}/{shape_id}"
        for phrase in (
            "measurement: unsupported measurement",
            "Unsupported measurement",
            "Raw rows",
            NOT_RECORDED,
        ):
            if phrase not in shape["text"]:
                errors.append(f"{shape_where}: missing explicit unsupported/empty phrase {phrase!r}")
        if "Tokens & limits" in shape["text"]:
            errors.append(f"{shape_where}: telemetry-only/empty shape incorrectly rendered agentic telemetry")
        if "unsupported measurement" not in shape["receipt"]:
            errors.append(f"{shape_where}: receipt does not expose the unsupported branch")
        if shape["canvases"]:
            errors.append(f"{shape_where}: unsupported detail unexpectedly mounted a canvas")
    for shape_id, row_count in (("null-speed", NOT_RECORDED), ("empty-speed", "0")):
        shape = shapes[shape_id]
        shape_where = f"{where}/{shape_id}"
        for phrase in (
            "measurement: ctx-sweep",
            "Throughput by depth",
            "Prefill speed vs. context depth",
            "Decode speed vs. context depth",
            NOT_RECORDED,
        ):
            if phrase not in shape["text"]:
                errors.append(f"{shape_where}: missing ctx-sweep empty phrase {phrase!r}")
        if "Unsupported measurement" in shape["text"] or "unsupported measurement" in shape["receipt"]:
            errors.append(f"{shape_where}: ctx-sweep shape was misclassified as unsupported")
        if f"per-depth rows: {row_count}" not in shape["receipt"]:
            errors.append(f"{shape_where}: receipt row count is not {row_count!r}")
        if shape["canvases"]:
            errors.append(f"{shape_where}: empty ctx-sweep shape unexpectedly mounted a canvas")
    zero = shapes["zero-agentic"]
    if (
        "measurement: agentic" not in zero["text"]
        or "Raw rows" not in zero["text"]
        or "0/1 = 0%" not in zero["text"]
    ):
        errors.append(f"{where}/zero-agentic: zero-valued outcome block or denominator is missing")
    if zero["evidenceHrefs"] != ["#fixture-evidence"]:
        errors.append(f"{where}/zero-agentic: explicit evidence was not scoped to the evidence block")
    instances = shapes["instances-agentic"]
    if "measurement: agentic" not in instances["text"] or "Per-instance (1)" not in instances["text"]:
        errors.append(f"{where}/instances-agentic: non-empty per-instance evidence is not an agentic outcome")
    for shape_id in (
        "empty-agentic",
        "empty-instances-agentic",
        "unsupported-rows",
        "null-speed",
        "empty-speed",
    ):
        if shapes[shape_id]["evidenceText"] != "Evidence: Not recorded":
            errors.append(f"{where}/{shape_id}: missing explicit evidence Not recorded state")
    if shapes["telemetry-agentic"]["evidenceHrefs"] != ["#fixture-evidence"]:
        errors.append(f"{where}/telemetry-agentic: explicit evidence was not retained")
    if palette:
        errors += palette_errors(page, label, palette)
    errors += error_errors(page, label, "empty-renderers")
