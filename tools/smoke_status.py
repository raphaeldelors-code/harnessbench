"""Regression checks for outcome symbols and small-sample uncertainty disclosures."""

from __future__ import annotations

from smoke_charts import small_sample_ci


CASES = {
    "perfect": (1, 1, 0, 0, 0, "✅"),
    "empty": (0, 2, 0, 2, 0, "⚠️"),
    "partial": (1, 4, 1, 1, 1, "⚠️"),
    "missing": (None, 4, 0, None, None, "📭"),
    "large": (1, 41, 40, 0, 0, "✅"),
}


def _check_ci(where: str, text: str, expected: str | None, errors: list[str]) -> None:
    if expected is None:
        if "small sample" in text:
            errors.append(f"{where}: unexpected small-sample disclosure for n > 40")
    elif expected not in text:
        errors.append(f"{where}: missing exact disclosure {expected!r}")


CARD_EMOJI = {"perfect": "✅", "empty": "⚠️", "partial": "⚠️", "missing": "⚠️", "large": "⚠️"}


def check_status_fixtures(page, label: str, errors: list[str]) -> None:
    """Render synthetic legal outcomes without touching the fetched site snapshot."""
    rendered = page.evaluate(
        """async () => {
            const [{modelRoundCard, modelDetail}, {renderRuns}, {renderResults}] = await Promise.all([
                import('./app/runmodels.js'), import('./app/runsview.js'), import('./app/results.js')
            ]);
            const make = () => document.createElement('div');
            const emptySite = {runs: [], model_runs: [], models: [], cohorts: [], uncohorted: [], generations: []};
            const siteWith = (runs) => ({...emptySite, runs});
            const model = (id, x, n, unresolved, empty, partial) => ({
                id, title: id, date: '2026-12-01', model: {slug: 'fixture-model'},
                dimensions: {dataset: 'fixture', harness: 'fixture'},
                agentic: {resolved: x, n_instances: n, unresolved, empty, partial, per_instance: []},
                rows: [], cells: []
            });
            const harness = (id, x, n, unresolved, empty, partial) => ({
                id, date: '2026-12-01', model: 'fixture-model', n_instances: n,
                legs: ['agent'], harnesses: {agent: {resolved: x, unresolved, empty, partial, per_instance: {}}},
                instances: [], dimensions: {dataset: 'fixture', harness: 'fixture'},
                windows: {agent: []}, versions: {}
            });
            const receipt = (el) => ({
                text: el?.textContent || '',
                emoji: el?.querySelector('.rcard__em')?.textContent || ''
            });
            const modelReceipt = (run) => receipt(modelRoundCard(run));
            const modelDetailView = (run) => {
                const mount = make();
                modelDetail(mount, run);
                return {
                    text: mount.textContent,
                    stats: [...mount.querySelectorAll('.rstat')].map((stat) => ({
                        emoji: stat.querySelector('.rstat__em')?.textContent || '', text: stat.textContent
                    }))
                };
            };
            const harnessReceipt = (run) => {
                const mount = make();
                renderRuns(mount, {site: siteWith([run])});
                return receipt(mount.querySelector('.rcard'));
            };
            const harnessDetail = (run) => {
                const mount = make();
                renderRuns(mount, {site: siteWith([run]), id: run.id});
                return {
                    text: mount.textContent,
                    stats: [...mount.querySelectorAll('.rstat')].map((stat) => ({
                        emoji: stat.querySelector('.rstat__em')?.textContent || '', text: stat.textContent
                    }))
                };
            };
            const harnessResults = (run) => {
                const mount = make();
                renderResults(mount, {site: siteWith([run])});
                return {
                    text: mount.textContent,
                    hero: mount.querySelector('.hero')?.textContent || '',
                    cards: [...mount.querySelectorAll('.scard')].map((card) => ({
                        text: card.textContent,
                        emoji: card.querySelector('.scard__result span')?.textContent || ''
                    })),
                    table: mount.querySelector('#leaderboard')?.textContent || ''
                };
            };
            const output = {agentic: {}, harness: {}};
            for (const [name, values] of Object.entries({
                perfect: [1, 1, 0, 0, 0], empty: [0, 2, 0, 2, 0],
                partial: [1, 4, 1, 1, 1], missing: [null, 4, 0, null, null],
                large: [1, 41, 40, 0, 0]
            })) {
                const mr = model(`agentic-${name}`, ...values);
                const hr = harness(`harness-${name}`, ...values);
                output.agentic[name] = {
                    receipt: modelReceipt(mr), detail: modelDetailView(mr)
                };
                output.harness[name] = {
                    receipt: harnessReceipt(hr), detail: harnessDetail(hr), results: harnessResults(hr)
                };
            }
            return output;
        }"""
    )
    where = f"{label}/status-and-interval-fixtures"
    for name, (x, n, unresolved, empty, _partial, expected_emoji) in CASES.items():
        expected_ci = small_sample_ci(x, n)
        for lane in ("agentic", "harness"):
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
        agentic = rendered["agentic"][name]
        stats = agentic["detail"]["stats"]
        if name in ("perfect", "empty") and stats:
            if stats[0]["emoji"] != expected_emoji:
                errors.append(
                    f"{where}/agentic/{name}/detail: resolved emoji {stats[0]['emoji']!r}, "
                    f"expected {expected_emoji!r}"
                )
            if unresolved == 0 and len(stats) > 1 and stats[1]["emoji"] == "❌":
                errors.append(f"{where}/agentic/{name}/detail: zero unresolved is marked unresolved")
            if empty == 0 and len(stats) > 2 and stats[2]["emoji"] == "⚠️":
                errors.append(f"{where}/agentic/{name}/detail: zero empty is marked as a caveat")
        harness = rendered["harness"][name]
        harness_stats = harness["detail"]["stats"]
        if harness_stats and harness_stats[0]["emoji"] != expected_emoji:
            errors.append(
                f"{where}/harness/{name}/detail: resolved emoji {harness_stats[0]['emoji']!r}, "
                f"expected {expected_emoji!r}"
            )
        results = harness["results"]
        for area in ("hero", "table"):
            _check_ci(f"{where}/harness/{name}/results/{area}", results[area], expected_ci, errors)
        for index, card in enumerate(results["cards"]):
            if card["emoji"] != CARD_EMOJI[name]:
                errors.append(
                    f"{where}/harness/{name}/results/card{index}: emoji {card['emoji']!r}, "
                    f"expected {CARD_EMOJI[name]!r}"
                )
            _check_ci(f"{where}/harness/{name}/results/card{index}", card["text"], expected_ci, errors)
