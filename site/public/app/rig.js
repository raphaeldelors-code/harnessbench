// rig.js — the machine page: every published number was produced on this hardware, one
// generation at a time. A component change starts a new generation, and runs across generations
// are not comparable — so the page states that plainly and links each generation to its runs.

import { node, setCrumbs, siteData, submenu } from "./main.js";
import { LANE_HUE, renderTimeline } from "./matrix.js";
import { allRuns, card, kv } from "./ui.js";

const rigOf = (r) => r.rig_id || r.hardware || (r.dimensions || {}).rig || "?";

/** A legend swatch matching a timeline mark: square, circle or diamond, in the mark's colour. */
function swatch(color, shape, text) {
  const round = shape === "circle" ? "border-radius:50%;" : shape === "diamond" ? "transform:rotate(45deg);" : "";
  return node("span", {}, [node("i", { style: `background:${color};${round}` }), text]);
}

function genCard(gen, mine) {
  const cpu = gen.cpu || {};
  const mem = gen.memory || {};
  const gpu = gen.gpu || {};
  const boot = (gen.storage || {}).boot_data || {};
  const second = (gen.storage || {}).secondary || {};
  const join = (parts) => parts.filter(Boolean).join(" · ");
  return card(
    `Generation ${gen.generation} — ${gen.id}`,
    gen.effective_from ? `effective ${gen.effective_from} · record verified ${gen.updated_utc || "?"}` : null,
    [
      kv([
        ["description", gen.description],
        ["cpu", join([cpu.model, cpu.cores != null ? `${cpu.cores} threads` : null])],
        ["memory", join([mem.size_gib != null ? `${mem.size_gib} GiB` : null, mem.channels, mem.speed_mt_s != null ? `${mem.speed_mt_s} MT/s` : null])],
        ["gpu", join([gpu.model, gpu.vram_gib != null ? `${gpu.vram_gib} GiB` : null, gpu.pcie_generation, gpu.pcie_lanes])],
        ["board", gen.board],
        ["boot + data", join([boot.model, boot.capacity_gib != null ? `${boot.capacity_gib} GiB` : null, boot.link, boot.role])],
        ["secondary storage", join([second.model, second.link, second.role])],
        ["os", gen.os],
        ["served by", gen.served_by],
        ...(gen.notes ? [["notes", gen.notes]] : []),
      ]),
      node("p", { className: "small" }, [
        node("a", {
          href: `#/runs?rig=${encodeURIComponent(gen.id)}`,
          text: mine.length
            ? `${mine.length} run${mine.length === 1 ? "" : "s"} on this generation →`
            : "no runs recorded on this generation yet",
        }),
      ]),
    ],
  );
}

function timelineCard(site) {
  const box = node("div", { className: "matrix" });
  renderTimeline(box, site, "all");
  return card("Runs across time", "one dot per run, by date", [
    box,
    node("div", { className: "legend" }, [
      swatch(LANE_HUE.harness, "square", "harness-lane runs"),
      swatch(LANE_HUE.model, "circle", "model-lane runs"),
      swatch("var(--ink-2)", "diamond", "config fingerprint changed"),
    ]),
  ]);
}

export function render(state) {
  const site = siteData();
  const mount = document.getElementById("rigMount");
  if (!site || !mount) return;
  setCrumbs([{ label: "Rig", href: "#/rig" }]);
  submenu("");
  mount.replaceChildren();
  const gens = [...(site.generations || [])].sort((a, b) => a.generation - b.generation);
  if (!gens.length) {
    mount.append(
      node("div", { className: "empty" }, [
        node("p", { className: "empty__title", text: "No rig recorded" }),
        node("p", { text: "data/hardware.json holds the rig record; without it no run is attributable to a machine." }),
      ]),
    );
    return;
  }
  const runs = allRuns(site);
  for (const gen of gens) mount.append(genCard(gen, runs.filter((r) => rigOf(r) === gen.id)));
  mount.append(timelineCard(site));
  mount.append(
    node("p", {
      className: "muted small",
      text:
        "Runs across generations are not comparable — a component change re-baselines every number. Within one " +
        "generation the Compare view says which pairs are controlled; anywhere else, treat differences as noise " +
        "until the dimensions say otherwise.",
    }),
  );
}
