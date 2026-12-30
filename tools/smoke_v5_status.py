"""Focused v5 comparability fixture checks for the smoke suite."""


def check_comparability_fixtures(page, label: str, errors: list[str]) -> None:
    from smoke_status import build_comparability_fixture, schema_errors

    fixture = build_comparability_fixture()
    errors.extend(schema_errors({"comparability": fixture}))
    rendered = page.evaluate(
        """async (site) => {
            const {renderResults} = await import('./app/results.js');
            const {rowsOf, comparabilityGroups, comparabilityNote} = await import('./app/resultrows.js');
            const base = rowsOf(site)[0];
            const withEngine = {...base, run: {...base.run, versions: {...base.run.versions, engine: 'engine-b'}}};
            const withServing = {...base, run: {...base.run, versions: {...base.run.versions, model_args: 'serving-b'}}};
            const notes = [comparabilityNote([base], [base, withEngine]),
                comparabilityNote([withEngine], [base, withEngine]),
                comparabilityNote([base], [base, withServing]),
                comparabilityNote([withServing], [base, withServing])];
            const resultSite = {...site, cohorts: site.runs.map((run, index) => ({
                id: `fixture-cohort-${index}`, kind: 'harness',
                held: {dataset: run.dimensions.dataset, rig: run.dimensions.rig,
                    config_fingerprint: run.dimensions.config_fingerprint},
                members: [{run: run.id, label: 'agent'}]
            }))};
            const mount = document.createElement('div');
            renderResults(mount, {site: resultSite});
            return {
                engineGroups: comparabilityGroups([base, withEngine]).length,
                servingGroups: comparabilityGroups([base, withServing]).length,
                noteTexts: notes,
                cohorts: [...mount.querySelectorAll('.benchmark-cohort')].map(section => ({
                    id: section.dataset.cohortId || '',
                    rows: [...section.querySelectorAll('tbody tr')].map(row => row.dataset.runId || ''),
                    text: section.textContent || ''
                }))
            };
        }""",
        fixture,
    )
    where = f"{label}/comparability-fixtures"
    for key in ("engineGroups", "servingGroups"):
        if rendered[key] != 2:
            errors.append(f"{where}: {key} should isolate a one-dimension difference, found {rendered[key]}")
    expected_dimensions = ("engine", "engine", "quant / serving", "quant / serving")
    if len(rendered["noteTexts"]) != 4 or any(
        "per-pair blockers" not in note
        or dimension not in note
        or "only one harness row is published" in note
        for note, dimension in zip(rendered["noteTexts"], expected_dimensions, strict=False)
    ):
        errors.append(f"{where}: singleton notes lack the expected per-pair blockers")
    expected = [(f"fixture-cohort-{index}", [run["id"]]) for index, run in enumerate(fixture["runs"])]
    actual = [(item["id"], item["rows"]) for item in rendered["cohorts"]]
    if actual != expected:
        errors.append(f"{where}: v5 cohorts mix incompatible rows; expected {expected!r}, found {actual!r}")
    for index, item in enumerate(rendered["cohorts"]):
        own = fixture["runs"][index]["dimensions"]["dataset"]
        other = fixture["runs"][1 - index]["dimensions"]["dataset"]
        if own not in item["text"] or other in item["text"]:
            errors.append(f"{where}/cohort{index}: cohort text crosses dataset boundaries")
