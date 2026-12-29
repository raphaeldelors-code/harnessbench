// runmodels.js — model-lane receipts and agentic, ctx-sweep, and unsupported details.

import {
  node,
  card,
  kv,
  table,
  fmtResolved,
  fmtNum,
  fmtInt,
  fmtWall,
  chip,
  smallSampleCI,
  outcomeEmoji,
  NOT_RECORDED,
} from "./ui.js";
import {
  isSpeedRun,
  benchKind,
  maxOf,
  sortDepthRows,
  speedCharts,
} from "./throughput.js";

const GH_TREE = "https://github.com/raphaeldelors-code/harnessbench/tree/main/runs/";
const GH_BLOB = "https://github.com/raphaeldelors-code/harnessbench/blob/main/runs/";
const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const rowsOf = (mr) => (Array.isArray(mr.rows) ? mr.rows : []);
const titleOf = (mr) => mr.title || mr.id || NOT_RECORDED;
const dateText = (mr) => mr.date || NOT_RECORDED;
const rowCount = (mr) => (Array.isArray(mr.rows) ? String(mr.rows.length) : NOT_RECORDED);
const AGENTIC_TALLY_KEYS = ["resolved", "unresolved", "empty"];

/** An empty object, denominator, null tally, or telemetry alone is not an outcome. */
export const isAgentic = (mr) => {
  const ag = mr?.agentic;
  if (!ag || typeof ag !== "object" || Array.isArray(ag)) return false;
  const tally = AGENTIC_TALLY_KEYS.some((key) =>
    typeof ag[key] === "number" && Number.isFinite(ag[key]),
  );
  const instances = Array.isArray(ag.per_instance) && ag.per_instance.length > 0;
  return tally || instances;
};

const modelSystem = (mr) => {
  const model = mr.model && typeof mr.model === "object" ? mr.model : {};
  const dims = mr.dimensions || {};
  const slug = model.slug || dims.model || NOT_RECORDED;
  return dims.harness && dims.harness !== "none" ? `${slug} × ${dims.harness}` : slug;
};

const percent = (value) =>
  value == null || !Number.isFinite(Number(value)) ? NOT_RECORDED : `${fmtNum(value, 2)}%`;
const rate = (value) =>
  value == null || !Number.isFinite(Number(value)) ? NOT_RECORDED : `${fmtNum(value, 1)} t/s`;
const hours = (value) =>
  value == null || !Number.isFinite(Number(value)) ? NOT_RECORDED : `${fmtNum(value, 2)} h`;
const patchLabel = (value) => (value == null ? NOT_RECORDED : value ? "yes" : "no");

const detailLink = (mr) =>
  node("a", { className: "btn", href: `#/runs/${encodeURIComponent(mr.id)}` }, ["Open run detail"]);
const publishedPayload = (mr) =>
  Array.isArray(mr.rows) && mr.rows.length > 0 && Array.isArray(mr.cells);
const evidencePath = (path) => path.split("/").map(encodeURIComponent).join("/");
const suppliedEvidence = (mr) =>
  !hasOwn(mr, "evidence") || mr.evidence == null
    ? []
    : Array.isArray(mr.evidence) ? mr.evidence : [mr.evidence];

/** Explicit evidence is retained even when a record has no published rows/cells payload. */
function evidenceLinks(mr) {
  const id = String(mr.id || "");
  const explicit = suppliedEvidence(mr).map((entry) => {
    const raw = typeof entry === "string" ? entry : entry?.href || entry?.url || entry?.path;
    if (!raw) return null;
    const value = String(raw);
    let href;
    if (/^https?:\/\//.test(value) || value.startsWith("#") || value.startsWith("/")) href = value;
    else if (value.startsWith("runs/")) href = `${GH_BLOB}${evidencePath(value)}`;
    else href = `${GH_BLOB}${encodeURIComponent(id)}/${evidencePath(value)}`;
    const label = typeof entry === "string" ? entry : entry.label || entry.path || value;
    return { href, label };
  }).filter(Boolean);
  const standard = publishedPayload(mr) && id ? [
    { href: `${GH_TREE}${encodeURIComponent(id)}`, label: `runs/${id} directory` },
    { href: `${GH_BLOB}${encodeURIComponent(id)}/run.json`, label: `runs/${id}/run.json` },
    {
      href: `${GH_BLOB}${encodeURIComponent(id)}/data/model_results.json`,
      label: `runs/${id}/data/model_results.json`,
    },
  ] : [];
  return [...explicit, ...standard].filter((link, index, all) =>
    all.findIndex((other) => other.href === link.href) === index,
  );
}

const receiptEvidence = (mr) => {
  const links = evidenceLinks(mr);
  if (!links.length) {
    return node("span", { className: "rcard__evidence", text: `Evidence: ${NOT_RECORDED}` });
  }
  const id = String(mr.id || "");
  const standard = publishedPayload(mr) && id ? `${GH_BLOB}${encodeURIComponent(id)}/run.json` : null;
  const link = links.find((item) => item.href === standard) || links[0];
  return node("span", { className: "rcard__evidence" }, [
    "Evidence: ",
    node("a", { className: "target-link", href: link.href, text: "Raw evidence", title: link.label }),
  ]);
};
const receiptLinks = (mr) =>
  node("p", { className: "receipt-links" }, [detailLink(mr), receiptEvidence(mr)]);
const backToRuns = () => node("p", {}, [node("a", { className: "target-link", href: "#/runs", text: "Back to runs" })]);
const modelMeta = (mr) =>
  node("p", { className: "rcard__meta" }, [
    node("span", { className: "rcard__lane", text: "model lane" }),
    " ",
    node("span", { className: "rcard__date", text: dateText(mr) }),
  ]);
const modelHeader = (mr) => {
  const branch = isSpeedRun(mr) ? "ctx-sweep" : isAgentic(mr) ? "agentic" : "unsupported measurement";
  return node("header", { className: "view-head" }, [
    node("h1", { text: titleOf(mr) }),
    node("p", { className: "view-sub", text: dateText(mr) }),
    node("p", { className: "view-sub", text: `model lane: ${modelSystem(mr)}` }),
    node("p", { className: "view-sub", text: `measurement: ${branch}` }),
    node("p", { className: "view-sub", text: mr.verdict ? `verdict ${mr.verdict}` : NOT_RECORDED }),
  ]);
};
const stat = (emoji, num, lab, title) =>
  node("div", { className: "rstat", title }, [
    node("span", { className: "rstat__em", text: emoji, "aria-hidden": "true" }),
    node("span", { className: "rstat__num", text: num }),
    node("span", { className: "rstat__lab", text: lab }),
  ]);

function manifestCard(mr) {
  const model = mr.model && typeof mr.model === "object" ? mr.model : {};
  const dims = mr.dimensions || {};
  return card("Manifest", mr.id || null, kv([
    ["date", dateText(mr)],
    ["model", model.slug || dims.model],
    ["family", model.family],
    ["quant", model.quant],
    ["engine", mr.engine],
    ["bench kind", isSpeedRun(mr) || isAgentic(mr) ? benchKind(mr) : NOT_RECORDED],
    ["harness", dims.harness],
    ["dataset", dims.dataset],
    ["rig", dims.rig || mr.hardware],
    ["config fingerprint", dims.config_fingerprint],
    ["instance set", dims.instance_set],
    ["standard", mr.standard],
    ["baseline", mr.baseline],
    ["profile", mr.profile],
    ["verdict", mr.verdict],
  ]));
}

/**
 * The build emits model_runs only after reading run.json and data/model_results.json.
 * Use those real files for a published rows/cells payload; never manufacture a fallback
 * for a hand-authored unsupported record that has no such payload. Explicit evidence is
 * always retained and is combined with, rather than allowed to hide, published files.
 */
function evidenceBlock(mr) {
  const links = evidenceLinks(mr);
  return node("div", { className: "evidence" }, [
    node("p", { className: "muted fineprint", text: links.length ? "Evidence:" : `Evidence: ${NOT_RECORDED}` }),
    links.length
      ? node("ul", {}, links.map((link) => node("li", {}, [node("a", { className: "target-link", href: link.href, text: link.label })])))
      : null,
  ]);
}

function speedRoundCard(mr) {
  const rows = rowsOf(mr);
  const peakTps = maxOf(rows, "tps");
  const peakPp = maxOf(rows, "pp");
  const depths = new Set(rows.map((row) => row?.leg).filter((leg) => leg != null && leg !== "")).size;
  const status = `ctx-sweep — peak decode ${rate(peakTps)}`;
  const dims = mr.dimensions || {};
  return card(titleOf(mr), mr.id || null, node("div", { className: "rcard", "data-run-id": mr.id, "data-lane": "model" }, [
    modelMeta(mr),
    node("p", { className: "rcard__sys", text: modelSystem(mr) }),
    node("p", { className: "rcard__head" }, [
      node("span", { className: "rcard__em", text: "📈", role: "img", "aria-label": status, title: status }),
      node("span", { className: "rcard__num", text: rate(peakTps) }),
      node("span", { className: "rcard__lab", text: "peak decode" }),
    ]),
    node("p", { className: "rcard__counts", text: `per-depth rows: ${rowCount(mr)}; peak prefill: ${rate(peakPp)}` }),
    node("div", { className: "rcard__chips" }, [
      chip("⚡", "ctx-sweep", "context-depth throughput sweep"),
      chip("📏", Array.isArray(mr.rows) ? `${depths} depths` : NOT_RECORDED, "recorded context depths"),
      dims.rig || mr.hardware ? chip("🖥", dims.rig || mr.hardware, "recorded rig") : null,
    ]),
    receiptLinks(mr),
  ]));
}

function speedModelDetail(mount, mr) {
  const rows = sortDepthRows(rowsOf(mr));
  const peakTps = maxOf(rows, "tps");
  const peakPp = maxOf(rows, "pp");
  const depths = new Set(rows.map((row) => row?.leg).filter((leg) => leg != null && leg !== "")).size;
  mount.append(backToRuns(), modelHeader(mr));
  mount.append(node("section", { className: "rband", "aria-label": "Headline numbers" }, [
    stat("⚡", rate(peakTps), "peak decode", "highest recorded decode rate across depths"),
    stat("🚀", rate(peakPp), "peak prefill", "highest recorded prefill rate across depths"),
    stat("📏", Array.isArray(mr.rows) ? String(depths) : NOT_RECORDED, "depths", "recorded context depths"),
  ]));
  mount.append(card("Throughput by depth", Array.isArray(mr.rows) ? "one request at a time, backend timings" : NOT_RECORDED,
    node("div", {}, [
      table(["depth", "new prompt tokens", "prefill (t/s)", "decode (t/s)", "draft accepted"], rows.map((row) => [
        row?.leg == null || row?.leg === "" ? NOT_RECORDED : row.leg === "empty" ? "empty" : String(row.leg).replace("pct", "%"),
        fmtInt(row?.in_tok),
        fmtNum(row?.pp, 1),
        fmtNum(row?.tps, 1),
        row?.draft_acc != null && row?.draft != null ? `${row.draft_acc}/${row.draft}` : null,
      ])),
      !rows.length ? node("p", { text: NOT_RECORDED }) : null,
    ]),
  ));
  speedCharts(mount, mr, rows);
  mount.append(manifestCard(mr));
  if (mr.notes) mount.append(card("Notes", null, node("p", { text: mr.notes })));
  mount.append(evidenceBlock(mr));
}

function agenticRoundCard(mr) {
  const ag = mr.agentic || {};
  const perf = ag.perf && typeof ag.perf === "object" ? ag.perf : {};
  const x = ag.resolved;
  const n = ag.n_instances;
  const resolved = fmtResolved(x, n);
  const emoji = outcomeEmoji(x, n, {
    unresolved: ag.unresolved,
    empty: ag.empty,
    partial: ag.partial,
  });
  const interval = smallSampleCI(x, n);
  const status = `resolved ${resolved}`;
  const dims = mr.dimensions || {};
  return card(titleOf(mr), mr.id || null, node("div", { className: "rcard", "data-run-id": mr.id, "data-lane": "model" }, [
    modelMeta(mr),
    node("p", { className: "rcard__sys", text: modelSystem(mr) }),
    node("p", { className: "rcard__head" }, [
      node("span", { className: "rcard__em", text: emoji, role: "img", "aria-label": status, title: status }),
      node("span", { className: "rcard__num", text: resolved }),
      node("span", { className: "rcard__lab", text: "resolved" }),
    ]),
    node("p", { className: "rcard__counts", text: `resolved ${resolved}${interval ? ` · ${interval}` : ""}; unresolved ${fmtInt(ag.unresolved)}; empty ${fmtInt(ag.empty)}` }),
    node("p", { className: "muted fineprint", text: `GPU-h: ${fmtNum(ag.gpu_hours, 2)}; resolved/GPU-h: ${fmtNum(ag.resolved_per_gpu_h)}; cache: ${percent(perf.cache_pct)}` }),
    node("div", { className: "rcard__chips" }, [
      chip("🧪", "model lane", "model-lane agentic round"),
      dims.dataset ? chip("📋", dims.dataset, "recorded dataset") : null,
      dims.rig || mr.hardware ? chip("🖥", dims.rig || mr.hardware, "recorded rig") : null,
      dims.harness ? chip("🤖", dims.harness, "recorded harness") : null,
    ]),
    receiptLinks(mr),
  ]));
}

function agenticModelDetail(mount, mr) {
  const ag = mr.agentic || {};
  const perf = ag.perf && typeof ag.perf === "object" ? ag.perf : {};
  const resolved = fmtResolved(ag.resolved, ag.n_instances);
  const emoji = outcomeEmoji(ag.resolved, ag.n_instances, {
    unresolved: ag.unresolved,
    empty: ag.empty,
    partial: ag.partial,
  });
  const interval = smallSampleCI(ag.resolved, ag.n_instances);
  const countEmoji = (value, positive) => value == null ? "📭" : value > 0 ? positive : "📊";
  mount.append(backToRuns(), modelHeader(mr));
  mount.append(node("section", { className: "rband", "aria-label": "Headline numbers" }, [
    stat(emoji, resolved, "resolved", `resolved — ${resolved}`),
    stat(countEmoji(ag.unresolved, "❌"), fmtInt(ag.unresolved), "unresolved", `unresolved — ${fmtInt(ag.unresolved)}`),
    stat(countEmoji(ag.empty, "⚠️"), fmtInt(ag.empty), "empty", `empty — ${fmtInt(ag.empty)}`),
    stat("⏱", hours(ag.gpu_hours), "GPU-hours", "recorded GPU-hours"),
    stat("⚡", fmtNum(ag.resolved_per_gpu_h), "resolved/GPU-h", "recorded resolved per GPU-hour"),
    stat("🎯", percent(perf.cache_pct), "cache hit", "recorded cache-hit percentage"),
  ]));
  if (interval) mount.append(node("p", { className: "muted fineprint", text: interval }));
  mount.append(manifestCard(mr));
  mount.append(rawRowsCard(mr));
  mount.append(card("Tokens & limits", null, kv([
    ["performance block", ag.perf && Object.keys(ag.perf).length ? "recorded" : NOT_RECORDED],
    ["requests", fmtInt(perf.requests)],
    ["input tokens", fmtInt(perf.in_tokens)],
    ["output tokens", fmtInt(perf.out_tokens)],
    ["encode average", fmtNum(perf.encode_avg)],
    ["encode median", fmtNum(perf.encode_med)],
    ["decode average", fmtNum(perf.decode_avg)],
    ["decode median", fmtNum(perf.decode_med)],
    ["cache hit", percent(perf.cache_pct)],
    ["MTP accuracy", percent(perf.mtp_acc_pct)],
    ["max output", fmtInt(perf.max_out)],
    ["errored trials", fmtInt(perf.errors)],
    ["phase wall", fmtWall(perf.phase_wall_s)],
    ["cap tokens", fmtInt(perf.cap_tokens)],
    ["VRAM", fmtNum(perf.vram_gib)],
    ["step cap", fmtInt(ag.steps_cap)],
    ["temperature", fmtNum(ag.temperature)],
    ["partial credit", fmtNum(ag.partial_credit)],
  ])));
  if (mr.notes) mount.append(card("Notes", null, node("p", { text: mr.notes })));
  const pi = Array.isArray(ag.per_instance) ? ag.per_instance : [];
  mount.append(card(pi.length ? `Per-instance (${pi.length})` : "Per-instance evidence", pi.length ? `${pi.length} instances` : NOT_RECORDED,
    pi.length
      ? table(["instance", "result", "steps", "patch", "credit"], pi.map((p) => [
        p?.instance,
        p?.result,
        fmtInt(p?.steps),
        patchLabel(p?.patch),
        p?.credit != null ? fmtNum(p.credit, 2) : null,
      ]))
      : node("p", { text: "No agentic per-instance evidence was recorded." }),
  ));
  mount.append(evidenceBlock(mr));
}

function rawRowsCard(mr) {
  const rows = rowsOf(mr);
  return card("Raw rows", Array.isArray(mr.rows) ? `${rows.length} rows` : NOT_RECORDED,
    node("div", {}, [
      rows.length
        ? table(["leg", "tag", "new prompt tokens", "output tokens", "prefill (t/s)", "decode (t/s)", "draft accepted"], rows.map((row) => [
          row?.leg,
          row?.tag,
          fmtInt(row?.in_tok),
          fmtInt(row?.out_tok),
          fmtNum(row?.pp, 1),
          fmtNum(row?.tps, 1),
          row?.draft_acc != null && row?.draft != null ? `${row.draft_acc}/${row.draft}` : null,
        ]))
        : node("p", { text: NOT_RECORDED }),
    ]),
  );
}

function unsupportedRoundCard(mr) {
  return card(titleOf(mr), mr.id || null, node("div", { className: "rcard", "data-run-id": mr.id, "data-lane": "model" }, [
    modelMeta(mr),
    node("p", { className: "rcard__sys", text: modelSystem(mr) }),
    node("p", { className: "rcard__head" }, [
      node("span", { className: "rcard__em", text: "⚠️", role: "img", "aria-label": "Unsupported measurement", title: "Unsupported measurement" }),
      node("span", { className: "rcard__num", text: NOT_RECORDED }),
      node("span", { className: "rcard__lab", text: "measurement" }),
    ]),
    node("p", { className: "rcard__counts", text: `Unsupported measurement; resolved ${NOT_RECORDED}; raw rows ${rowCount(mr)}` }),
    node("div", { className: "rcard__chips" }, [chip("⚠️", "unsupported measurement", "no recognized agentic or ctx-sweep shape")]),
    receiptLinks(mr),
  ]));
}

function unsupportedModelDetail(mount, mr) {
  mount.append(backToRuns(), modelHeader(mr));
  mount.append(card("Unsupported measurement", mr.id || null, node("div", {}, [
    node("p", { text: "unsupported measurement: this record has neither a recognizable agentic outcome block nor a ctx-sweep measurement shape." }),
    node("p", { text: `Resolved counts: ${NOT_RECORDED}. Raw rows: ${rowCount(mr)}.` }),
  ])));
  mount.append(manifestCard(mr), rawRowsCard(mr));
  if (mr.notes) mount.append(card("Notes", null, node("p", { text: mr.notes })));
  mount.append(evidenceBlock(mr));
}

export function modelRoundCard(mr) {
  mr = mr || {};
  if (isSpeedRun(mr)) return speedRoundCard(mr);
  if (isAgentic(mr)) return agenticRoundCard(mr);
  return unsupportedRoundCard(mr);
}

export function modelDetail(mount, mr) {
  mr = mr || {};
  if (isSpeedRun(mr)) return speedModelDetail(mount, mr);
  if (isAgentic(mr)) return agenticModelDetail(mount, mr);
  return unsupportedModelDetail(mount, mr);
}
