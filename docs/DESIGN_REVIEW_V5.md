# Design review — site v5 global benchmark explorer

Review date: 2026-12-30  
Branch / starting HEAD: `redesign/site-v5` / `0c9916fce4a0d1955cdd7847087beabfb1054868`  
Inputs: `SPEC.md`, the committed v5 plan, all three `v5_mockups` variants, the
TB21 and context-scaling direction artifacts, `docs/DESIGN_RULES.md`, the v4
review, and the current frontend.

## Decision

Keep the Field ledger visual language and the three top-level routes. Replace the
harness-only Results ledger with a global, grouped explorer, but do not copy the
mockups literally. The benchmark index is navigation within Results, not a fourth
top-level view. Derive groups and summary counts from the existing generated
`site.cohorts`, `site.runs`, and `site.model_runs` fields; do not invent a new data
schema or hand-edit generated JSON.

The mockups establish a useful benchmark-first hierarchy. Their tables, charts,
counts, and anchor behavior do not establish a safe implementation contract.

## Critical findings

### 1. Results currently cannot answer the v5 question

`site/public/app/results.js:1-2,117-146` and
`site/public/app/resultrows.js:1-2,21-47` explicitly exclude model-lane records.
The renderer returns a harness-only empty state and never reads `site.model_runs`.
Consequently the landing cannot show task-success leaderboards, comparable model
cohorts, or the seven independent context-depth measurements. This is a deliberate
replacement of the old harness-only contract, not a small extension.

### 2. Ranking and comparability need a stronger contract than the mockups provide

The current table puts a small-sample interval inside the Resolved cell and has no
dedicated Wilson 95% CI column (`site/public/app/resultrows.js:164-185`). The
mockups omit a dedicated CI column and visible interval whiskers, and use
`indicative order; overlapping intervals` rather than the required exact label
`Indicative order — intervals overlap` (for example,
`v5_mockups/01-hero-scorecard.html:3` and the corresponding sections in the other
two variants). Their bar charts also encode only point estimates.

Implementation must group by the recorded dataset, instance set, rig, harness/model
system, held conditions, and config fingerprint. It must show exact `x/N = %`
values and intervals, and must not assign numeric competition ranks or medals when
relevant pairwise intervals overlap. The generic competition-ranking rule in
`docs/DESIGN_RULES.md:6,14` is therefore subordinate to the newer v5 Wilson rule.

### 3. Context-depth speed cannot be presented as one cross-config chart

The current detail chart helper supports multiple series and cycles its color list
with modulo (`site/public/app/charts.js:188-206`). The mockups show decode curves
while their details tables contain both prefill and decode values, so the visible
chart does not provide separate access to both measures (for example,
`v5_mockups/01-hero-scorecard.html:3`). The direction artifact’s shared context
curves are also not a valid substitute for the v5 requirement.

Each speed run gets one model/config card. Prefill and decode need separate charts
or an accessible toggle, exact values in a details table, and an explicit statement
that curves are not cross-config rankings. Different `config_fingerprint` values
must never be combined into a ranking or a single curve.

## High-severity findings

### 4. Information hierarchy is duplicated rather than progressive

All three mockups repeat the same systems in a global table and again in detailed
cohort tables/charts. `v5_mockups/01-hero-scorecard.html:3-4` contains both
`.global-group` and `.cohort` representations; the other variants use the same
pattern with different CSS hiding rules. This makes the landing a wall of tables
instead of overview → group → evidence.

Use a concise derived summary, a benchmark index, one leaderboard per comparable
cohort, and expandable secondary metadata. Per-instance verdicts and raw files
remain in run detail. Do not copy the mockups’ hardcoded `10 models · 3 comparable
groups · 7 context-depth runs` count; counts must come from `site.json`.

### 5. Mockup deep links do not match the router

The mockups use anchors such as `#sb6-sample`, `#sb40`, and `#speed`
(`v5_mockups/01-hero-scorecard.html:3`). The application router uses
`#/<view>[/<id>][?key=value…]` (`site/public/app/state.js`). The implementation must
use links such as `#/results?bench=<cohort-id>` and an explicit All benchmarks route,
without adding a top-level view.

### 6. Exact chart values must remain available

`site/public/app/charts.js:37-56,77-119,125-186,202-287` provides DOM value tables,
but the mockups hide `.table-wrap` in the chart-first variant and hide detailed
charts in the enhanced-table variant (`v5_mockups/01-hero-scorecard.html:4`).
Hiding the exact equivalent makes the visual encoding the only source of values.
Leaderboard tables remain visible; speed details remain keyboard-accessible and
contain both measures. Charts need visible Wilson whiskers or an equivalent visible
uncertainty treatment, direct labels, and a non-color value path.

### 7. Phone and accessibility behavior is incomplete in the direction artifacts

The mockup phone CSS uses `td:before{content:attr(data-label)...}` while its table
cells do not supply `data-label` attributes
(`v5_mockups/01-hero-scorecard.html:5`). The shared `table()` helper does supply
those attributes and header associations (`site/public/app/ui.js:190-207`), so the
production implementation must preserve them rather than copy the mockup markup.
The mockups also use horizontal table scrolling; the repository requires stacked
phone tables and no horizontal scroll (`docs/DESIGN_RULES.md:52-55`).

Canvas charts currently have image labels and value tables but no complete per-mark
hover/focus interaction layer (`site/public/app/charts.js`). New charts must retain
semantic HTML/table equivalents, keyboard-reachable details, visible focus, and
text labels rather than relying on hue or canvas alone.

### 8. Runs and Method lack required v5 information

The merged archive and detail routes exist, but `site/public/app/runsview.js:102-139`
has no benchmark-type/model/run-ID filtering or shareable URL filter state. The
Method view has seven legacy sections and no concise three-benchmark-type
explanation (`site/public/app/method.js:30-70,182-200`). Add filtering without
removing per-leg outcomes, caveats, raw evidence links, or detail routes. Add
plain-language definitions for harness comparison, task success, context-depth
speed, resolved counts, Wilson intervals, efficiency units, and the rule that
incompatible runs are not ranked together.

## Medium-severity findings

- The mockups contain static counts and generated timestamps that can become stale;
  all production counts and labels must be data-derived.
- Existing chart labels can be ellipsized and values can be placed beyond a narrow
  plot (`site/public/app/charts.js:23-28,93-115,240-283`). Check label collisions,
  especially for long system names and phone widths, during implementation.
- Existing status tokens are meaningful status/text colors, not a categorical
  palette. Do not “fix” them by generating new hues. Any genuinely categorical
  multi-series palette must be separately documented and validated; one-model and
  one-config small multiples avoid that problem.
- The old `docs/DESIGN_RULES.md:61-64` prohibition on cohort/axis pickers conflicts
  with the newer v5 benchmark index. The v5 index is a deliberate direction
  refinement; it is not a controlled-diff panel or a cross-dataset comparison.

## Deliberate deviations from the mockups and older direction

1. Replace `#sb6-sample`-style anchors with router-compatible Results query links.
2. Derive all counts and rows from generated data; never copy mockup counts as data.
3. Remove duplicate global/detail tables from the landing and use progressive
   disclosure for secondary metadata and evidence.
4. Add dedicated Wilson CI columns and visible uncertainty treatment; use the exact
   required indicative-order label.
5. Provide separate prefill and decode access for every speed run, one model/config
   per card, with exact details tables.
6. Preserve the three existing top-level routes and all run-detail/evidence links.
7. Supersede the v4 harness-only Results description and the older generic ranking
   language where they conflict with v5’s global explorer and Wilson-overlap rule.
8. Do not change raw evidence or the generated data schema for this view. If a
   derived projection is needed, validate it and keep it out of generated JSON.
9. Browser visual inspection, Playwright, and browser dependency installation were
   not performed in this container. Static review and cheap gates only; the parent
   will run browser gates.

## Review conclusion

The benchmark-first direction is sound, but the implementation must be a new
comparability- and uncertainty-aware explorer rather than a visual copy. The next
step is to commit this review, then implement the grouped Results explorer,
archive filters, Method definitions, and focused static smoke coverage in separate
logical commits.
