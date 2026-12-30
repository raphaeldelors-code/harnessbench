// ui.js — the small markup helpers every view reuses: the element builder, the number
// formatters, the verdict vocabulary, badges, the honest empty state, Wilson CI and
// competition ranking. One definition so every screen measures and labels things the
// same way (DESIGN_RULES: counts always paired with %, status colors stay stable).

/** Element builder: node("div", {className, text, href, …attrs}, [children]). */
export function node(tag, attrs = {}, children = []) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "text") el.textContent = v;
    else if (k === "className") el.className = v;
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of [].concat(children)) {
    if (c == null || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}

/** Keep summary items intact; narrow views can hide separators and stack the items. */
export function summaryChildren(text) {
  const [first, ...rest] = String(text).split(" · ");
  return [
    node("span", { className: "summary__item", text: first || "" }),
    ...rest.flatMap((part) => [
      node("span", { className: "summary__separator", text: " · " }),
      node("span", { className: "summary__item", text: part }),
    ]),
  ];
}

// — formatters —
export const NOT_RECORDED = "Not recorded";
export const fmtInt = (v) => (v == null ? NOT_RECORDED : Math.round(v).toLocaleString("en-US"));
/** "6/10 = 60%" — counts always paired with percentages (DESIGN_RULES #7). */
export function fmtResolved(x, n) {
  if (x == null || n == null || !n) return NOT_RECORDED;
  const p = (100 * x) / n;
  return `${x}/${n} = ${p.toFixed(1).replace(/\.0$/, "")}%`;
}
export const fmtPct = (v, dp = 1) => (v == null ? NOT_RECORDED : `${(100 * v).toFixed(dp)}%`);
export function fmtWall(s) {
  if (s == null) return NOT_RECORDED;
  if (s >= 3600) return `${(s / 3600).toFixed(1)} h`;
  if (s >= 60) return `${(s / 60).toFixed(1)} min`;
  return `${Math.round(s)} s`;
}
export function fmtTokens(v) {
  if (v == null) return NOT_RECORDED;
  if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(1)}k`;
  return String(Math.round(v));
}
export const fmtNum = (v, dp = 2) => {
  if (v == null || !Number.isFinite(Number(v))) return NOT_RECORDED;
  const text = Number(v).toFixed(dp);
  return text.includes(".") ? text.replace(/0+$/, "").replace(/\.$/, "") : text;
};
/** Total token usage only when all three source measurements are present. */
export const tokenTotal = (s) => {
  const values = [s.input_tokens, s.output_tokens, s.cache_tokens];
  return values.every((v) => typeof v === "number" && Number.isFinite(v))
    ? values.reduce((sum, v) => sum + v, 0)
    : null;
};

// — verdict vocabulary (v2 R/P/U/E + legacy T=timeout); emoji feed the visual strips —
export const VERDICTS = {
  R: { label: "resolved", cls: "v-r", emoji: "✅" },
  P: { label: "partial", cls: "v-p", emoji: "⚠️" },
  E: { label: "empty patch", cls: "v-e", emoji: "⚠️" },
  U: { label: "unresolved", cls: "v-u", emoji: "❌" },
  T: { label: "timeout", cls: "v-t", emoji: "⏱️" },
};
/** A verdict cell (scorecard strips, heatmap, run-detail tables): the emoji is decorative
 *  and the full status label is always visible — task, verdict, cap hit, wall seconds. */
export function verdictEmoji(code, label) {
  const v = VERDICTS[code] || { label: code || "no verdict", cls: "", emoji: "?" };
  const full = label || v.label;
  return node("span", { className: `strip__cell ${v.cls}`.trim(), title: full }, [
    node("span", { text: v.emoji || "?", "aria-hidden": "true" }),
    node("span", { text: full }),
  ]);
}

// — badges pair a recognizable symbol with a visible label and a fuller tooltip. —
export const badge = (emoji, label, title = label) =>
  node("span", { className: "badge", title }, [
    node("span", { text: emoji, "aria-hidden": "true" }),
    node("span", { text: label }),
  ]);
/** A text chip (hero facts, caveat row): decorative emoji + words; title carries the rest. */
export function chip(emoji, text, title) {
  return node("span", { className: "hchip", title: title || null }, [
    node("span", { text: emoji, "aria-hidden": "true" }),
    text,
  ]);
}

// — shared run vocabulary (the results and runs views label runs identically) —
const DAY = 86400000;
/** Day-precision UTC ms from "YYYY-MM-DD…"; null when absent or unparseable. */
export const dateOf = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ""));
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null;
};
/** The system label: harness (leg as fallback) × model. */
export const systemLabel = (run, leg) =>
  `${run.dimensions?.harness || leg || "harness"} × ${run.model || NOT_RECORDED}`;
/** Dataset label: dimensions.dataset wins, then dataset.name. */
export const datasetLabel = (run) => run.dimensions?.dataset || run.dataset?.name || NOT_RECORDED;
/** Trust badges (decisions 2–4 in .worklog.md): 🆕 ≤14 days old, ✅ official grader, ⚠️ legacy/caveated. */
export function flags(run, generated) {
  const out = [];
  const d = dateOf(run.date);
  const g = dateOf(generated);
  if (d != null && g != null && (g - d) / DAY <= 14) out.push(badge("🆕", `new — published ${run.date}`));
  if (run.standard === "v2" && run.official_grader !== false)
    out.push(badge("✅", "official grader — rewards come from the official eval reports only"));
  if (run.standard !== "v2" || (run.caveats && run.caveats.length))
    out.push(
      badge(
        "⚠️",
        run.standard !== "v2"
          ? "legacy run — pre-standard manifest; historical, not comparable to v2 rows"
          : "carries caveats — read the run detail before comparing",
      ),
    );
  return out;
}

/** Wilson score interval for x/n at 95% (z=1.96); null when n is 0. */
export function wilson(x, n, z = 1.96) {
  if (!n) return null;
  const p = x / n;
  const z2 = z * z;
  const den = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / den;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / den;
  return [Math.max(0, center - half), Math.min(1, center + half)];
}

/** Small samples carry their interval next to the point estimate (DESIGN_RULES #14). */
export function smallSampleCI(x, n) {
  if (n == null || !n || n > 40) return null;
  const missing = `n=${fmtInt(n)} small sample · 95% CI: ${NOT_RECORDED}`;
  if (x == null || x < 0 || x > n) return missing;
  const ci = wilson(x, n);
  return ci ? `n=${fmtInt(n)} small sample · 95% CI ${fmtPct(ci[0])}–${fmtPct(ci[1])}` : missing;
}

/** Aggregate run status: mixed or incomplete outcomes are amber, never a clean pass. */
export function outcomeEmoji(x, n, { unresolved = 0, empty = 0, partial = 0 } = {}) {
  if (x == null || n == null || !n) return "📭";
  if (empty === n && !unresolved && !partial) return "⚠️";
  if (x === 0 && unresolved === n && !empty && !partial) return "❌";
  if (partial > 0 || empty > 0 || unresolved > 0 || x !== n) return "⚠️";
  return "✅";
}

/** Visible words for the shared outcome symbol; never a bare emoji receipt. */
export function outcomeLabel(x, n, options = {}) {
  const emoji = outcomeEmoji(x, n, options);
  if (emoji === "✅") return "resolved";
  if (emoji === "❌") return "unresolved";
  if (emoji === "📭") return "not recorded";
  return "partial / empty / caveat";
}

/** Competition ranking (1,2,3,3,5) over items by a numeric key, higher is better. */
export function competitionRanks(items, value) {
  const vals = items.map(value);
  return items.map((_, i) => 1 + vals.filter((v) => v > vals[i]).length);
}

// — cards, key/value blocks, tables —
/** A card: heading row (title + optional muted note) and one body. */
export function card(title, note, body) {
  return node("section", { className: "card" }, [
    node("div", { className: "card__head" }, [
      node("h2", { className: "card__title", text: title }),
      note ? node("span", { className: "card__note", text: note }) : null,
    ]),
    body,
  ]);
}

/** A key/value grid; missing measurements stay visible instead of disappearing. */
export function kv(rows) {
  return node(
    "dl",
    { className: "kv" },
    rows.flatMap(([k, v]) => [
      node("dt", { text: k }),
      node("dd", {}, [v && v.nodeType ? v : v == null || v === "" ? NOT_RECORDED : String(v)]),
    ]),
  );
}

let tableSerial = 0;
/** A table; every cell carries its column label and explicit header association so
 *  phones can stack it into cards without losing the native header row. */
export function table(head, rows) {
  const serial = ++tableSerial;
  const headerIds = head.map((_, i) => `tbl-${serial}-h${i}`);
  const td = (c, i) => {
    const attrs = { "data-label": head[i], headers: headerIds[i] };
    return c && c.nodeType
      ? node("td", attrs, [c])
      : node("td", attrs, [c == null || c === "" ? NOT_RECORDED : String(c)]);
  };
  return node("div", { className: "table-wrap" }, [
    node("table", { className: "tbl" }, [
      node("thead", {}, [node("tr", {}, head.map((h, i) => node("th", { id: headerIds[i], text: h, scope: "col" })))]),
      node("tbody", {}, rows.map((r) => node("tr", {}, r.map(td)))),
    ]),
  ]);
}

/** The honest empty state: emoji, one plain sentence, and a way to make data appear. */
export function emptyState(emoji, sentence, link) {
  return node("section", { className: "empty" }, [
    node("div", { className: "empty__emoji", text: emoji, "aria-hidden": "true" }),
    node("p", { className: "empty__text", text: sentence }),
    link ? node("a", { className: "btn", href: link.href }, [link.text]) : null,
  ]);
}

/** The standard "no runs yet" empty state (spec step 1): links to #/method § Add a run. */
export const noRuns = (sentence) =>
  emptyState("📭", sentence || "No runs yet — the site fills itself after the first bench.", {
    text: "How to add the first run",
    href: "#/method",
  });
