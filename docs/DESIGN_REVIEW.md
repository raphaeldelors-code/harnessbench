# Design review — harnessbench site (results / runs / method)

Date: 2026-12-05 · Reviewer: Claude Code · Scope: `site/public/index.html`,
`site/public/app/*.js`, `site/public/style/tokens.css`
Method: audited against the two installed skills — **web-design-guidelines** (Vercel,
191 rules, `references/command.md`) and **frontend-design** (Anthropic, visual-identity
guidance) — plus the repo's own `docs/DESIGN_RULES.md` (28 honesty rules, non-negotiable).
Owner verdict driving this work: *"too much text, not enough graphs, icons, emojis."*

## 0. Measured baseline

| Metric | Measured | Where |
|---|---|---|
| `<svg>` elements site-wide | **0** | all views |
| Canvas charts | **2** small ones | results sparkline (56px tall, 2 points), run-detail wall bars (top-15) |
| Method view prose | **≈630 words** (re-measured: 643 in string literals), longest prose block "What we measure" ≈96 words over 2 paragraphs (53 + 44) | `app/method.js:13-18` |
| Run detail prose | **≈299 words, 0 emoji glyphs** | `app/runsview.js:73-249` |
| Results bare numeric cells | **≈60** (leaderboard 2×8 cells, stat band 5 stats, takeaway ~6 numbers, compare panel ~10 when open) | `app/results.js:64-241` |
| Emoji inventory | 🆕✅⚠️🥇🥈🥉📭 only — flags, verdict chips, empty states; run detail renders none | `app/ui.js:46-91,148-161` |

## 1. Vercel Web Interface Guidelines audit

### Critical

- `site/public/app/main.js:44` — `current()` (→ `state.js:14` `decodeURIComponent`) runs
  **outside** the `try` at `:48`. A malformed hash (e.g. `#/results/%E0%A4%A`) throws an
  uncaught `URIError`: blank `#view`, no footer, console error. Violates the 0-console-errors
  acceptance bar and the hydration signal (`#foot`) whenever a stale/bad link is shared.
  Fix: parse inside the guarded `route()` and fall back to the honest error card.

### Major

- `site/public/index.html` — no **skip link** to `main#view` (rule: "Headings hierarchical
  `<h1>`–`<h6>`; include skip link for main content"). Keyboard users tab through brand + 3
  nav links on every view; with the redesign's longer pages this matters more.
- `site/public/index.html:20` / `main.js:43-58` — view swaps are async (fetch + hash
  changes) with no **`aria-live`** region on `#view` (rule: "Async updates … need
  `aria-live="polite"`"). Screen-reader users get no announcement when a view replaces
  the old one or when the compare panel opens.

### Minor

- `site/public/app/charts.js:14` — `host.clientWidth` is a **layout read during render**
  (rule: "No layout reads in render"). Fine at current scale; the new wall chart must not
  add more (measure once per mount, redraw on the existing debounced resize).
- `site/public/app/ui.js:23` — `toLocaleString("en-US")` **hardcodes a locale** (rule:
  "Numbers/currency: use `Intl.NumberFormat` not hardcoded formats"). Same for the
  fixed date strings; acceptable for a lab notebook, but note it.
- `site/public/app/ui.js:25-42` — no **non-breaking spaces** in formatted values
  (`"29.1 min"`, `"17.3M"`) (rule: `10&nbsp;MB`). Numbers can wrap away from units.
- `site/public/app/runsview.js:64` — **straight quotes** (`id "${id}"`); rule: curly
  `“ ”` or restructure the sentence.
- `site/public/app/runsview.js:52,209` — `'→'` / `'←'` appended to link text
  ("Open run detail →", "← All runs") — frontend-design template trait #5; also
  `runsview.js:107,134,214,248` join meta strings with `' · '` (trait #5). Remove in
  the redesign; provenance lists stay as fine-print lines, not dot-joined prose.
- `site/public/style/tokens.css:199-217` — `.tbl` number columns lack
  **`font-variant-numeric: tabular-nums`** (only `.stat__num` at `:236` has it). Rules:
  tabular-nums for number columns/comparisons; leaderboard efficiency columns will
  misalign visually.
- `site/public/style/tokens.css:58-66` — no **`text-wrap: balance`** on `h1`/`h2`
  (rule: prevents widows).
- `site/public/style/tokens.css:50-57` — no **`touch-action: manipulation`**, no
  intentional `-webkit-tap-highlight-color` (rules: Touch & Interaction).
- `site/public/index.html` — no **`<meta name="theme-color">`**, no `color-scheme`
  (rules: Dark Mode & Theming). Light-only site today; `theme-color` still applies.
- `site/public/app/ui.js:69-70` (`systemLabel`), run/instance ids — identifiers are not
  wrapped in **`translate="no"`** (rule: Locale & i18n — brand names, code tokens).
- `site/public/app/results.js:197-215` — inline table links (system name, run link) have
  no minimum 40px tap target outside the phone media query (repo rule #24; tokens.css
  `--tap` is applied to nav/buttons but not inline `td a`).
- Accepted, documented: raw ISO dates (`2026-12-05`) and `·`-joined **fine-print**
  provenance lines are machine-truthful and match the data layer; keeping them is
  deliberate, not an oversight.

### Passes (notable)

Semantic HTML throughout (tables, `nav`, `dl`, real `<a>`/`<button>`); heading hierarchy
h1→h2; `:focus-visible` ring (`tokens.css:79-82`) and no `outline:none` anywhere; no
`transition: all`, no `user-scalable=no`, no `onClick` divs, no icon-only buttons without
labels; `aria-label`s on compare checkboxes (`results.js:198`), canvases
(`charts.js:38,75`), leg nav; URL reflects state (`cmp`, `?leg=` params); honest empty
states with a way forward (`ui.js:148-161`); `<noscript>` fallback; `lang="en"`; error
card with technical detail behind `<details>` (`main.js:17-26`); charts direct-label
values (numbers never read off pixels) — consistent with DESIGN_RULES.

## 2. frontend-design critique

**The UI reads as a well-behaved default dashboard, not as a benchmark lab notebook.**
Specifics:

1. **Text-first where it should be scored.** Method is a ≈630-word wall with a ≈96-word
   opening block; run detail is ≈299 words and renders **zero** emoji despite being the
   place verdicts live. Results presents ≈60 bare numeric cells and one 56px sparkline.
   The owner's complaint is exactly this: the design encodes rigor as prose.
2. **"Big number + small label" is the default treatment.** The stat band
   (`tokens.css:220-247`) is the generic KPI row the skill warns about — five equal
   cards, no hierarchy, no verdict. The page has no single memorable element; everything
   is the same weight.
3. **Template chrome (trait #5):** `'·'`-joined meta strings
   (`runsview.js:214,248`), `'→'`/`'←'` on links (`:52,209`), monospace-ish data labels.
4. **SaaS-card kit lite (trait #4):** every block is an identical white rounded card
   (same radius, same 1px border, same padding) — outline/border does no hierarchical
   work; a card can't tell a verdict from a definition.
5. **No identity.** System-ui + one blue accent + neutral gray is the palette anyone
   would reach for. The subject — graded patches, caps, GPU-hours, a trophy — has a
   natural visual language (score sheets, status colors, medals) that the site only
   touches in verdict chips.
6. **The sparkline is weak evidence dressed as a chart.** Two points, both dated the
   same day, x-axis = row index not time. It reads as a trend when there is no trend.
   (DESIGN_RULES: bars over pies, direct labels — same spirit applies here.)

**What is genuinely good and must survive:** the stable status-color vocabulary
(resolved=green, partial/empty=amber, unresolved=red, timeout=purple); the takeaway
sentence (one ranked verdict up top); denominators everywhere (`6/10 = 60%`); computed
caveats; fine-print provenance; drill-down to raw evidence; the honest empty states.
The redesign keeps all of it and changes the *encoding*, not the *rigor*.

## 3. Visual-density plan

Every row below replaces prose or bare numbers with a graph, bar, icon, status color or
emoji. Emoji restricted to the spec allowlist (🏆 🥇 🥈 ✅ ⏱️ ❌ ⚡ 🧮 🔗 📏 📊 🖥 🔁 ⚠️ 📋);
existing 🥉📭🆕 stay (already shipped, recognizable); decorative emoji get
`aria-hidden="true"`, meaningful ones get adjacent text or a `title`.

**Results view**

| Now | Becomes |
|---|---|
| 5-equal stat cards | **Hero verdict banner**: 🏆 + best system + big resolved % + chip row (✅ tasks x/N · ⏱ wall · ⚡ resolved/GPU-h · 🧮 tokens) + ×-vs-#2 anchor |
| takeaway sentence (prose) | folded into hero as the ×-vs-#2 lead line ("5.6× more tasks per GPU-hour than #2") |
| bare leaderboard numbers | **scorecard per system**: medal, big %, flat progress bar, emoji metric rows, per-task emoji strip (✅/⚠️/❌/⏱️ with per-task `title`s), collapsible per-task wall times |
| (nothing) | **wall-time bar chart per task** — canvas, both systems, dashed cap marker at the real `per_instance_timeout_s`, direct second labels, honest capnote |
| (nothing) | **task heatmap** — DOM/CSS emoji cells (systems × tasks) with wall seconds inside and full instance-id titles |
| caveats only inside compare | **caveat chips** always visible: 📏 n-size · ⏱ timeouts at cap · 🖥 single rig · 🔁 single run |
| provenance in run detail only | **fine-print footer** on results (recorded_utc, engine, cap, harness versions) |
| numbers table as the page | numbers table stays **below** as the drill-down spine (visible — smoke gate clicks its first checkbox; not hidden in `<details>`) |

**Run detail**

| Now | Becomes |
|---|---|
| seven-questions card, ≈299 words | collapsed `<details>`; `<summary>` keeps "This run, in seven questions"; computed caveats + evidence links inside (still in DOM) |
| (nothing above fold) | **visual stat band**: emoji + big numbers per leg (✅ resolved x/N, ⏱ wall, ⚡ /GPU-h, 🧮 tokens) |
| plain per-instance table (verdict letter chips) | **emoji verdicts** + status colors + **inline wall bars** scaled to the cap; cap-hit instances titled |
| wall bars top-15 canvas | kept verbatim (aria-label prefix "Wall time per instance" — smoke assertion at `tools/smoke.py:224` depends on it) |

**Runs list** — scannable cards: status emoji (best verdict across legs), key numbers
(resolved, wall, /GPU-h), dataset/rig chips; "Open run detail" without the arrow.

**Method** — seven icon-headed `<details>` accordions; ≤ ~300 words visible outside
`<details>` (summaries + the deeper-reading line); every rigor phrase the gate checks
(stays in rendered text): "resolved/GPU-h" and "Wilson" in the metrics summary, the rig
id in the rig summary, the `hb prep…` commands visible in `#add-a-run`, and
METHODOLOGY.md / DATA_FORMAT.md in a visible line.

**Comparability** — a 🔗 chip ("same model · rig · dataset · instance set") computed
from the dims actually held across the compared rows (`results.js:100-116` logic),
printed wherever two systems are compared. Never implied, always computed.

## 4. Redesign direction — hybrid mock, refined

Starting point: the approved hybrid (`/spec/variants/scorecard.html` hero +
`analytics.html` charts/heatmap + `enhanced_table.html` table/caveats treatment),
built on the real sb6 run. Refined with frontend-design critique; **every deviation
from the mocks is recorded here with its reason.**

### Deviation register

1. **All-caps eyebrow labels → sentence case.** Mocks use uppercase tracked labels
   (`scorecard.html:22,106`; `analytics.html:24,66`; `enhanced_table.html:22,24,77`).
   frontend-design explicitly lists "using all caps for labels" as an AI-default tell.
   Vercel's "Title Case for headings" rule conflicts with the skill; the skill wins for
   a design-identity brief — sentence case throughout, documented here.
2. **Green gradient hero → flat deep-green panel.** `scorecard.html:19-20` uses a
   3-stop green gradient. DESIGN_RULES #19 (no gradients) + skill trait #4 (gradient
   washes as decoration). A flat `#14532d`-family panel reads bolder and calmer; green
   is the resolved-vocabulary color, so the hero is on-brand, not decorative.
3. **Dark takeaway banner rejected.** `enhanced_table.html:17` (near-black `#18181b` +
   acid green `#4ade80`) is AI-default cluster trait #2 verbatim. The flat green hero
   covers the same job (one loud verdict) without the tell.
4. **Repo emoji 🏗📈🧪🌐🎯➗ dropped** (`analytics.html:121-126,134`). Outside the
   spec allowlist (hard rule 9). Task identity comes from the task name + full
   instance-id `title`s instead.
5. **⏱️-for-unresolved-at-cap rejected.** Mocks show ⏱️ on qwen-code's django cell
   (`analytics.html:143`, `scorecard.html:142`). DESIGN_RULES #20 stable vocabulary
   wins: R→✅, P/E→⚠️, U→❌, T→⏱️ (legacy only). Cap-hit info moves to cell `title`s
   ("hit the 1500 s cap"), the wall chart's cap marker, and the computed capnote —
   which is *more* honest, since ⏱️ currently means "timeout verdict", not "hit the cap".
6. **System chart colors green/indigo → blue/teal.** Mocks color systems
   green + indigo (`analytics.html:50`, `enhanced_table.html:52-53`); green is the
   resolved-status color and indigo/purple collides with timeout. New pairing:
   system 1 = `--accent` blue `#2456a6`, system 2 = new `--accent-2` teal `#0e7490`
   (defined in `style/redesign.css`; `tokens.css` is frozen at 394 lines). Legend +
   direct labels disambiguate; purple stays reserved.
7. **Sparkline removed.** Two same-date points on an index axis is a trend without a
   trend (§2.6). Replaced by the per-task grouped wall chart, which shows real variance.
   `CANVASES["results"]` re-syncs to `"Wall time per task"` in the same commit
   (hard rule 7); the runs-detail prefix "Wall time per instance" is unchanged
   (`tools/smoke.py:224`).
8. **Gradient progress bars / minibars → flat single-color bars** (DESIGN_RULES #19,
   skill trait #4). Width still encodes the value; direct labels still print numbers.
9. **Numbers table stays visible, not in `<details>`.** Mocks hide it
   (`analytics.html:155`). The spec allows either, but the smoke gate clicks the first
   checkbox in `#leaderboard` and Playwright requires visibility — a closed `<details>`
   would break CI. The table becomes the drill-down *below* the visuals instead.
10. **KPI strip → hero verdict banner.** `analytics.html:84-89`'s four equal KPI cards
    are exactly the generic treatment §2.2 criticizes; the spec's hero (trophy + big %
    + chips + ×-anchor) replaces it and gives the page one memorable element.
11. **`'·'`-joined meta and `→`/`←` arrows removed** from nav/links/cards (traits #5,
    §1 minor). Fine-print keeps a provenance *list* feel (one fact per line group),
    which is content, not chrome.
12. **Head-to-head panel** = the existing checkbox-driven compare panel, restyled with
    flat bars + the new 🔗 comparability chip (computed, never implied — DESIGN_RULES).
13. **Existing 🥉📭🆕 emoji kept** — already shipped and recognizable; rule 9 governs
    additions, and removing them would be a regression, not a refinement.

### Invariants (non-negotiable)

- All 28 DESIGN_RULES honored: denominators on every ratio, counts paired with %,
  comparability printed, limitations visible, drill-down to raw evidence, honest empty
  states, one ranked spine, stable status vocab, one color per model in charts.
- Render from existing `site.json` fields only; new numbers (×-vs-best, cap counts,
  chip dims) derived client-side exactly as the current takeaway/compare rows do.
- Reuse `ui.js` helpers (`node`, fmt fns, `systemLabel`, verdict map); extend the
  verdict map with an emoji field rather than duplicating vocab.
- Wall chart renders only when at least one leg has `windows` data (current site.json
  does); otherwise an honest empty card, no canvas. Cap marker from
  `versions.per_instance_timeout_s` (1500 s), scale includes the cap.
- Mobile-first: no horizontal page scroll at 390px; grid children `minmax(0,1fr)` /
  `min-width:0`; wide tables in `.table-wrap`; heatmap cells shrink with the viewport.
- No new dependencies; charts are hand-written canvas (existing `charts.js` patterns:
  `role="img"`, aria-label, dpr scaling, direct labels, CSS-var colors).
- Every source file ≤ 400 lines; `tokens.css` frozen — new styles go in
  `style/redesign.css` (+ `style/views.css` if needed), linked from `index.html`.
- Audit fixes land with the redesign: skip link + `aria-live="polite"` on `#view` +
  hash-parse inside the guarded `route()` (commit 2), tabular-nums / text-wrap /
  touch-action / theme-color in `redesign.css`, curly quotes and arrow removal in
  the views they occur in (commits 3–4).

## 5. Implementation plan

| Commit | Contents | Files |
|---|---|---|
| 1 | this review | `docs/DESIGN_REVIEW.md` |
| 2 | foundations: `redesign.css`, `<link>`s, skip link, aria-live, hash-parse fix, hero banner + comparability chip inside `#statband`, scorecards, leaderboard restyled below | `style/redesign.css`, `index.html`, `app/hero.js`, `app/scorecards.js`, `app/results.js`, `app/main.js`, `app/ui.js` |
| 3 | charts: wall-time-per-task canvas (cap marker + capnote), task heatmap, caveat chips, fine-print footer, sparkline removed; run-detail visual pass (stat band, emoji verdicts + inline wall bars, seven-questions collapsed); **CANVASES re-sync** | `app/charts.js`, `app/results.js`, `app/runsview.js`, `tools/smoke.py` (registry + adjacent comment only) |
| 4 | method accordions (≤ ~300 visible words, gate phrases preserved) + runs-list visual pass | `app/method.js`, `app/runsview.js`, `style/views.css` |

Gates before every commit: `ruff check .`, `ruff format --check .`, `node --check` on
every `app/*.js` (looped — `node --check` with multiple files only checks the first),
`python3 -m bench build` (restore `site.json` if the timestamp dirties it),
`python3 tools/validate_data.py`. `tools/smoke.py` is **not** run in this container;
the parent re-runs the browser gate after merge.
