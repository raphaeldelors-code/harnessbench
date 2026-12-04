// state.js — the URL hash is the whole view state: which view, which record, which filters.
//
// Grammar: #/<view>[/<segment>…][?key=value&key=value]. Lists are comma-joined
// (harness=pi,opencode), so a link is short, shareable and survives a reload or a
// back-button press. Nothing else in the app keeps view state of its own.

const VIEWS = ["overview", "compare", "runs", "rig", "methodology"];

function encodeHash(view, segments, params) {
  const seg = (segments || []).filter((s) => s !== null && s !== undefined && s !== "").map(encodeURIComponent);
  const qs = [];
  for (const [k, v] of Object.entries(params || {})) {
    if (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length)) continue;
    qs.push(`${encodeURIComponent(k)}=${encodeURIComponent(Array.isArray(v) ? v.join(",") : v)}`);
  }
  return `#/${view}${seg.length ? "/" + seg.join("/") : ""}${qs.length ? "?" + qs.join("&") : ""}`;
}

/** Read the current hash into {view, segments, params} — never throws on junk input. */
export function parseHash(hash) {
  const raw = (hash || "").replace(/^#\/?/, "");
  const qAt = raw.indexOf("?");
  const path = qAt === -1 ? raw : raw.slice(0, qAt);
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  const view = VIEWS.includes(parts[0]) ? parts[0] : "overview";
  const params = {};
  const qs = new URLSearchParams(qAt === -1 ? "" : raw.slice(qAt + 1));
  for (const [k, v] of qs.entries()) params[k] = v;
  return { view, segments: parts.slice(1), params };
}

export function current() {
  return parseHash(location.hash);
}

/** Replace the hash (adds a history entry, which is what the back button wants). */
export function navigate(view, segments, params) {
  const next = encodeHash(view, segments, params);
  if (next !== location.hash) location.hash = next;
}

/** Merge params into the current view without moving anywhere; "" clears a key. */
export function setState(patch) {
  const cur = current();
  const params = { ...cur.params, ...patch };
  for (const [k, v] of Object.entries(patch)) if (v === "" || v === null) delete params[k];
  navigate(cur.view, cur.segments, params);
}

/** Multi-value filter chips: a value is on when it is in the comma list. */
export function listParam(key) {
  const v = current().params[key];
  return v ? String(v).split(",").filter(Boolean) : [];
}

export function toggleParam(key, value) {
  const on = listParam(key);
  const next = on.includes(value) ? on.filter((x) => x !== value) : [...on, value];
  setState({ [key]: next.join(",") });
}

export function hasParam(key, value) {
  const on = listParam(key);
  return !on.length || on.includes(value);
}

/** Run `fn(state)` now and on every hashchange; returns an unsubscribe function. */
export function subscribe(fn) {
  const run = () => fn(current());
  window.addEventListener("hashchange", run);
  run();
  return () => window.removeEventListener("hashchange", run);
}

export const views = VIEWS;
