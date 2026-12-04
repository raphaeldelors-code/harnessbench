// methodology.js — the site's claims page: how a run is produced and graded, why some runs
// may be compared and others may not, and what the published numbers therefore mean. Prose
// only; the numbers live in the other views. The full text is docs/METHODOLOGY.md in the repo.

import { node, setCrumbs, siteData, submenu } from "./main.js";

const h2 = (text) => node("h2", { text });
const h3 = (text) => node("h3", { text });
const p = (text) => node("p", { text });
const ul = (items) => node("ul", {}, items.map((text) => node("li", { text })));
const li = (lead, rest) => node("li", {}, [node("b", { text: `${lead} — ` }), rest]);

function laneCard() {
  return node("section", { className: "card" }, [
    node("div", { className: "card__head" }, [
      node("h2", { className: "chart__title", text: "Two lanes, two questions" }),
      node("span", { className: "card__note", text: "never compared with each other" }),
    ]),
    node("div", { className: "prose" }, [
      li(
        "Harness lane",
        "how much does the agent harness matter when the model is fixed? Every run serves the same model " +
          "and measures resolved tasks, tokens, wall time and calls across harnesses. Its numbers answer " +
          "quality questions and never mix with model-lane speed numbers.",
      ),
      li(
        "Model lane",
        "did an engine or quantisation setting make the served model faster? Rounds are tuning experiments " +
          "measured in prefill throughput (pp) and decode throughput (tps). Its numbers answer serving-speed " +
          "questions and claim nothing about task quality.",
      ),
    ]),
  ]);
}

function harnessCard() {
  return node("section", { className: "card" }, [
    node("div", { className: "card__head" }, [
      node("h2", { className: "chart__title", text: "How a harness run is produced" }),
    ]),
    node("div", { className: "prose" }, [
      ul([
        "The model is the constant: identical task text, repo snapshot and base commit for every harness. " +
          "The harness keeps its own system prompt and tools — that is the measured variable.",
        "Clean isolation: each harness runs headless in the official sweb.eval.* image, with the portable " +
          "runtime read-only and a per-harness home. No harness sees another's state.",
        "Grading happens outside the harness: the patch git diff is re-applied and graded by the official " +
          "SWE-bench grader in a fresh container, FAIL_TO_PASS and PASS_TO_PASS. A harness cannot mark itself " +
          "resolved.",
        "Deterministic dataset: a fixed instance subset per cohort; only cohorts on the same subset compare.",
        "Significance: pairwise exact two-sided McNemar on discordant resolved counts, labelled " +
          "p<.001 / p<.01 / p=X.XX / ns — never a bare 0.00.",
        "Reproducibility: every run keeps run.json, data/versions.json and gzip-persisted raw patches, so a " +
          "third party can re-grade without re-running.",
      ]),
    ]),
  ]);
}

function modelCard() {
  return node("section", { className: "card" }, [
    node("div", { className: "card__head" }, [
      node("h2", { className: "chart__title", text: "How a model round is produced" }),
    ]),
    node("div", { className: "prose" }, [
      ul([
        "A round is one tuning experiment. Legs come out mechanically from row tags: warm* rows keep their " +
          "leg, otherwise the prefix before the first hyphen; the original label survives in the tag. Leg " +
          "meanings are never recorded after the fact by guessing.",
        "Warm rows are cold-load artifacts: excluded from every chart, cell and median, kept in the raw table " +
          "dimmed.",
        "The noise floor is manual: verdicts (INFO / KEEP / CONFIRM-KEEP / REVERT / UNDO) are human calls. " +
          "A KEEP stays provisional until a later round reproduces it, which promotes it to CONFIRM-KEEP; " +
          "no verdict means INFO. Both directions must move together or be explained.",
        "Seeded rounds that do not clear the bar are named on the page, not hidden: single-rep cells are " +
          "single measurements (the tooltip carries the rep count), and rounds whose input sizes differ " +
          "cannot form a two-leg cell at all.",
      ]),
    ]),
  ]);
}

function comparabilityCard(site) {
  const runs = [...(site.runs || []), ...(site.model_runs || [])];
  const legacy = runs.filter((r) => r.standard !== "v2").length;
  const cohorts = (site.cohorts || []).length;
  return node("section", { className: "card" }, [
    node("div", { className: "card__head" }, [
      node("h2", { className: "chart__title", text: "What may be compared" }),
    ]),
    node("div", { className: "prose" }, [
      p(
        `Two runs are comparable when every dimension but one is identical and both were written to the ` +
          `current standard (v2). A cohort is a set of v2 runs that hold everything but the varied dimension; ` +
          `only cohort members get charted together. ${legacy} of ${runs.length} published runs predate the ` +
          `standard and are kept read-only, never in a cohort; ${cohorts} cohort${cohorts === 1 ? "" : "s"} ` +
          `exist today.`,
      ),
      p(
        "The rig has generations: a component change starts a new one, and runs across generations are not " +
          "comparable — the Rig page says which generation every run came from.",
      ),
      h3("What this site may not claim"),
      ul([
        "Nothing about task quality from model-lane numbers — the model lane measures serving speed only.",
        "No cross-model comparability of harness scores: a harness number means something against other " +
          "harnesses on the same model, never across models.",
        "No engine attribution: one rig, one serving stack (llama-swap); a strata version change is a " +
          "dimension, not a causal claim.",
        "No leaderboard from model-lane bars: they index each model slug's own rounds.",
      ]),
    ]),
  ]);
}

function gatesCard() {
  return node("section", { className: "card" }, [
    node("div", { className: "card__head" }, [
      node("h2", { className: "chart__title", text: "Gates every publish passes" }),
    ]),
    node("div", { className: "prose" }, [
      ul([
        "Schema validation per lane (plus the rig cross-check) on every run before it is published.",
        "site.json is rebuilt from the run records by site/build.py — the site is generated data, never " +
          "hand-edited.",
        "A headless smoke run at 1280px and 390px checks every canvas actually paints pixels, both lanes " +
          "hydrate, and the console is clean.",
      ]),
    ]),
  ]);
}

export function render(state) {
  const site = siteData();
  const mount = document.getElementById("methodologyMount");
  if (!site || !mount) return;
  setCrumbs([{ label: "Methodology", href: "#/methodology" }]);
  submenu("");
  mount.replaceChildren(
    laneCard(),
    harnessCard(),
    modelCard(),
    comparabilityCard(site),
    gatesCard(),
    node("p", {
      className: "muted small",
      text: "The long form — including the exact record schemas and the migrate-legacy story — lives in " +
        "docs/METHODOLOGY.md and docs/DATA_FORMAT.md in the repository.",
    }),
  );
}
