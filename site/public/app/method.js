// method.js — #/method, the static explanation: what we measure, how a run works,
// metric definitions, datasets, comparability rules, the rig, and how to add a run.
// The seven sections (each ≤150 words, with #add-a-run) land in the method+docs commit;
// this shell states the scope and links the deeper docs.

import { node, card } from "./ui.js";

const GH = "https://github.com/raphaeldelors-code/harnessbench/blob/main/";

export function renderMethod(mount) {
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
    card(
      "What we measure",
      null,
      node("div", {}, [
        node("p", {
          text: "Seven sections: what we measure, how a run works (prep → run → eval → build), metric definitions, the datasets, the comparability rules, the rig we measure on, and how to add a run.",
        }),
        node("p", {}, [
          "Deeper reading: ",
          node("a", { href: `${GH}docs/METHODOLOGY.md` }, ["docs/METHODOLOGY.md"]),
          " and ",
          node("a", { href: `${GH}docs/DATA_FORMAT.md` }, ["docs/DATA_FORMAT.md"]),
          ".",
        ]),
      ]),
    ),
  );
}