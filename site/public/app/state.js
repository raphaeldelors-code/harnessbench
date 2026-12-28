// state.js — the URL hash is the only UI state: every view is deep-linkable and shareable.
// Grammar: #/<view>[/<id>][?key=value&key=value…]. No comparison or picker state lives here.

export const VIEWS = ["results", "runs", "method"];

/** Parse a hash string into {view, id, params}. Unknown views fall back to results. */
export function parseHash(hash = location.hash) {
  const raw = String(hash || "").replace(/^#\/?/, "");
  const q = raw.indexOf("?");
  const path = q === -1 ? raw : raw.slice(0, q);
  const query = q === -1 ? "" : raw.slice(q + 1);
  const segs = path.split("/").filter(Boolean);
  const view = VIEWS.includes(segs[0]) ? segs[0] : "results";
  const id = segs.length > 1 ? decodeURIComponent(segs.slice(1).join("/")) : null;
  const params = {};
  for (const [k, v] of new URLSearchParams(query)) params[k] = v;
  return { view, id, params };
}

/** Current route, parsed from location.hash. */
export function current() {
  return parseHash(location.hash);
}

/** Rebuild a hash for a route, retaining only explicitly supplied deep-link params. */
export function buildHash({ view, id, params }) {
  const qs = Object.entries(params || {})
    .filter(([, v]) => v !== "" && v != null)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");
  let h = `#/${view}`;
  if (id) h += `/${encodeURIComponent(id)}`;
  if (qs) h += `?${qs}`;
  return h;
}

/** Navigate by hash; no-op when the hash already matches (no hashchange would fire). */
export function navigate(hash) {
  if (location.hash === hash) return false;
  location.hash = hash;
  return true;
}

/** Run fn on every hash change. */
export function subscribe(fn) {
  window.addEventListener("hashchange", fn);
}
