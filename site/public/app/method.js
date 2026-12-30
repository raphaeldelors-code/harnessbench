// method.js — #/method: the static explanation, seven sections in plain language
// (each ≤150 words, SPEC step 4), collapsed into icon-headed accordions so the page
// reads in a few visible words and the depth is one click away. "Add a run" ships
// open — the exact commands are the actionable part. The gate phrases (hb prep,
// METHODOLOGY.md, DATA_FORMAT.md, Wilson, resolved/GPU-h, the rig id) live in the
// summaries or the footer: inner_text() of a closed <details> only sees its
// <summary>, and tools/smoke.py checks the method page for exactly those strings.

import { node, kv, emptyState, NOT_RECORDED } from "./ui.js";
import { benchmarkTypeDefinitions, comparabilityDefinition } from "./methodcontent.js";

const GH = "https://github.com/raphaeldelors-code/harnessbench/blob/main/";
const docLink = (name) =>
  node("a", { className: "inline-link", "data-inline-link": "true", href: `${GH}docs/${name}` }, [name]);

/** One method section: a card holding a single disclosure. The summary carries the
 *  icon, the title and the gist; the body carries the depth. */
function accordion(emoji, title, note, body, open = false) {
  return node("section", { className: "card acc", "aria-label": title }, [
    node("details", { open, className: "acc__details" }, [
      node("summary", {}, [
        node("span", { className: "acc__em", text: emoji, "aria-hidden": "true" }),
        node("span", { className: "acc__title", role: "heading", "aria-level": "2", text: title }),
        note ? node("span", { className: "acc__note", text: note }) : null,
      ]),
      node("div", { className: "acc__body" }, body),
    ]),
  ]);
}

// — the seven sections —
function whatWeMeasure() {
  return accordion("📊", "What we measure", "the two lanes, and why their numbers never mix", [
    node("p", {}, [
      "HarnessBench measures how much the agent harness matters when the model is fixed: the same SWE-bench tasks, run through different harnesses, all pointed at one local model served on one rig. Patches are graded in official SWE-bench eval containers, so a harness cannot mark itself resolved — rewards come only from the grader.",
    ]),
    node("p", {}, [
      "A second lane (model rounds) tunes the engine and quantization of the served model; the two lanes answer different questions and their numbers are never mixed. This site renders only what the data layer says is comparable, and says why the rest is not.",
    ]),
    benchmarkTypeDefinitions(),
  ]);
}

function howARunWorks() {
  return accordion("🔁", "How a run works", "prep, run, eval, build", [
    node("ol", {}, [
      node("li", {}, [node("code", { text: "hb prep" }), " — clone the instance repos and fetch the base commits."]),
      node("li", {}, [node("code", { text: "hb run --harness X" }), " — one harness (one leg) over the instance set, inside eval containers, against the served model."]),
      node("li", {}, [node("code", { text: "hb eval --harness X" }), " — official SWE-bench grading of the leg's predictions."]),
      node("li", {}, [node("code", { text: "hb build" }), " — fold every run into one generated data file; the site fetches it once."]),
    ]),
    node("p", {}, [
      "A whole comparable experiment is ",
      node("code", { text: "hb profile run <id>" }),
      ": every leg in one rig session, so the legs are comparable by construction. ",
      node("code", { text: "hb report" }),
      " prints the leaderboard table from ",
      node("code", { text: "out/" }),
      ".",
    ]),
  ]);
}

function metricDefinitions() {
  return accordion("📏", "Metric definitions", "resolved, wall_s, resolved/GPU-h, tokens, Wilson 95% CI", kv([
    ["resolved", "the official grader passed every test for the instance. Counts are always shown paired with the percentage (x/N = p%). In plain language, resolved x/N = % means x resolved tasks out of N, with % = 100*x/N; for example, 6/10 = 60%."],
    ["wall_s", "seconds of harness wall time for the instance or leg — including model-swap stalls where recorded."],
    ["resolved/GPU-h", "efficiency = resolved tasks per GPU-hour: resolved ÷ (wall_s / 3600), with wall_s converted from seconds to hours."],
    ["tokens", "input + output + cache tokens the agent consumed; the breakdown is in each cell's tooltip."],
    ["Wilson 95% CI", "a binomial confidence interval on resolved%, computed in your browser. Wide intervals on small N mean the ranking is not yet meaningful. Overlapping Wilson 95% intervals mean the rates cannot be distinguished confidently, so ordering is indicative rather than a firm rank."],
    ["prefill/decode tok/s", "For speed runs, prefill/decode tok/s is tokens per second at each context depth; prefill and decode are reported separately."],
    ["verdicts", "R resolved · P partial · E empty patch · U unresolved · T timeout (legacy)."],
  ]));
}

function datasets() {
  return accordion("📋", "Datasets", "sb40 today, sb10 legacy — and why they never mix", [
    node("p", {}, [
      node("strong", { text: "sb40" }),
      " — the current set: 40 instances, a deterministic subset of SWE-bench Lite (princeton-nlp/SWE-bench_Lite). The id list lives in ",
      node("code", { text: "data/instances/sb40_new.json" }),
      ", and every run pins the exact set by its content hash in ",
      node("code", { text: "dimensions.instance_set" }),
      ".",
    ]),
    node("p", {}, [
      node("strong", { text: "sb10" }),
      " — a legacy first-10 subset used by the 2026-11 pilot runs. Those runs are archived under ",
      node("code", { text: "archive/runs-2026-11/" }),
      " and are never comparable to v2 rows.",
    ]),
    node("p", {}, [
      "Comparisons across different instance sets are marked not comparable — the dataset and instance set are dimensions, not decoration.",
    ]),
  ]);
}

function comparabilityRules() {
  return accordion("🔗", "Comparability rules", "two numbers are comparable only when every dimension but one matches", [
    node("p", {}, [
      "A number only means something next to a number that differs from it in one way. Every run declares its full experimental position: lane, harness, model, config fingerprint, dataset, instance set, and rig. Two runs may be compared only when every dimension but the varied one is identical. ",
      node("a", { className: "inline-link", "data-inline-link": "true", href: "#/results" }, ["#/results"]),
      " groups comparable cohorts from those dimensions, shows their metadata and ordering, keeps context-depth speed separate, and links to run evidence; there is no controlled-diff panel.",
    ]),
    node("p", {}, [
      "Runs on different rig generations are not comparable. Pre-standard (legacy) runs are historical: listed, badged ⚠️, and never joined to a comparison.",
    ]),
    comparabilityDefinition(),
  ]);
}

function rigSection(site) {
  const gens = site && Array.isArray(site.generations) ? site.generations : [];
  if (!gens.length) {
    const section = accordion(
      "🖥",
      "Rig",
      "Rig history was not recorded",
      emptyState("📭", "Rig history was not recorded", {
        text: "Read how to add a run",
        href: "#/method",
      }),
    );
    section.id = "rig-history";
    return section;
  }
  const block = (value) => {
    const g = value && typeof value === "object" ? value : {};
    const gpu = g.gpu?.model
      ? `${g.gpu.model}${g.gpu.vram_gib != null ? ` (${g.gpu.vram_gib} GiB)` : ""}`
      : null;
    const cpu = g.cpu?.model
      ? `${g.cpu.model}${g.cpu.cores != null ? ` (${g.cpu.cores} cores)` : ""}`
      : null;
    const memory = g.memory?.size_gib != null ? `${g.memory.size_gib} GiB` : null;
    return node("div", { "data-generation-id": g.id || "" }, [
      node("p", {}, [
        node("strong", { text: `${g.id || NOT_RECORDED} — generation ${g.generation ?? NOT_RECORDED}` }),
        g.effective_from ? ` · since ${g.effective_from}` : "",
      ]),
      kv([
        ["GPU", gpu],
        ["CPU", cpu],
        ["Memory", memory],
        ["Board", g.board],
        ["OS", g.os],
        ["Served by", g.served_by],
        ["Updated", g.updated_utc],
        ["Notes", g.description || g.notes],
      ]),
    ]);
  };
  const note = gens.length === 1
    ? `${gens[0]?.id || NOT_RECORDED} — published rig history`
    : `${gens.length} published rig generations`;
  const section = accordion("🖥", "Rig", note, gens.map(block));
  section.id = "rig-history";
  return section;
}

function addARun() {
  const el = accordion(
    "⚡",
    "Add a run",
    "hb prep, hb run, hb eval, hb build",
    [
      node("pre", { text: ["hb prep", "hb run --harness <leg>", "hb eval --harness <leg>", "hb build"].join("\n") }),
      node("p", {}, [
        "Or declare a whole experiment and run every leg in one session: ",
        node("code", { text: "hb profile run sb40-6way-harness" }),
        ", then ",
        node("code", { text: "hb validate && hb build" }),
        ". ",
        docLink("METHODOLOGY.md"),
        " carries the rules; ",
        docLink("DATA_FORMAT.md"),
        " every published file.",
      ]),
    ],
    true, // open by default: the exact commands are the actionable part of the page
  );
  el.id = "add-a-run";
  return el;
}

export function renderMethod(mount, { site }) {
  mount.append(
    node("header", { className: "view-head" }, [
      node("h1", { text: "Method" }),
      node("p", {
        className: "view-sub",
        text: "How this site measures coding-agent systems, and what it is allowed to claim.",
      }),
    ]),
  );
  mount.append(
    whatWeMeasure(),
    howARunWorks(),
    metricDefinitions(),
    datasets(),
    comparabilityRules(),
    rigSection(site),
    addARun(),
  );
  mount.append(
    node("p", { className: "muted" }, [
      "Deeper reading: ",
      docLink("METHODOLOGY.md"),
      " and ",
      docLink("DATA_FORMAT.md"),
      ".",
    ]),
  );
}
