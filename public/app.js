// ClearPath UI: polls the change log every 3 s and keeps the map in step.
const POLL_MS = 3000;
const TYPES = {
  road_closure: { label: "Closure", color: "#d62728" },
  lane_closure: { label: "Lane closure", color: "#ff7f0e" },
  detour: { label: "Detour", color: "#ff7f0e" },
  flooding: { label: "Flooding", color: "#1f77b4" },
  power_outage: { label: "Outage", color: "#e6c200" },
  weather_alert: { label: "Weather", color: "#8e44ad" },
  security_zone: { label: "Security zone", color: "#111111" },
  shelter: { label: "Shelter", color: "#2ca02c" },
  other: { label: "Other", color: "#7f8c8d" },
};
const OPACITY = { high: 0.95, medium: 0.7, low: 0.4 };

const state = {
  area: null,
  map: null,
  cursor: 0,
  features: new Map(), // id -> { feature, layer }
  zoneCircles: new Map(),
  types: new Set(Object.keys(TYPES)),
  status: "both",
  lastOk: 0,
};

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

async function getJSON(url, opts) {
  const res = await fetch(url, opts);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error || res.statusText), { status: res.status });
  return body;
}

function fmtTime(iso) {
  if (!iso) return null;
  return new Intl.DateTimeFormat("en-US", {
    timeZone: state.area.timezone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  }).format(new Date(iso));
}

function fmtWindow(p) {
  const s = fmtTime(p.starts_at);
  const e = fmtTime(p.ends_at);
  if (s && e) return `${s} → ${e}`;
  if (s) return `from ${s}`;
  if (e) return `until ${e}`;
  return "time unknown";
}

function ago(iso) {
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)}m ago` : `${Math.round(s / 3600)}h ago`;
}

// ---------- map ----------

function styleFor(p) {
  const t = TYPES[p.type] || TYPES.other;
  const op = OPACITY[p.confidenceLabel] ?? 0.6;
  const dashed = p.status === "scheduled" || p.type === "security_zone";
  return {
    color: t.color,
    fillColor: t.color,
    opacity: op,
    fillOpacity: p.precision === "approx" ? 0 : op * 0.8,
    weight: 3,
    dashArray: dashed ? "6 6" : null,
  };
}

function makeLayer(f) {
  const p = f.properties;
  const style = styleFor(p);
  const layer = f.geometry.type === "LineString"
    ? L.polyline(f.geometry.coordinates.map(([lng, lat]) => [lat, lng]), { ...style, weight: 6 })
    : L.circleMarker([f.geometry.coordinates[1], f.geometry.coordinates[0]], { ...style, radius: 5 + p.severity * 2 });
  layer.bindPopup(() => popupHtml(f.properties), { maxWidth: 320 });
  layer.on("popupopen", () => loadSources(f.id, layer));
  return layer;
}

function popupHtml(p, sourcesHtml = "<em>loading sources…</em>") {
  return `<div class="popup">
    <h3>${p.status === "scheduled" ? "🕒 " : ""}${esc(p.title)}</h3>
    <p>${esc(p.summary)}</p>
    <p><strong>${esc(fmtWindow(p))}</strong>${p.recurrence_note ? `<br>${esc(p.recurrence_note)}` : ""}</p>
    <p><span class="badge ${p.confidenceLabel}">${p.confidenceLabel} · ${Math.round(p.confidence * 100)}%</span>
       ${p.source_count} source${p.source_count === 1 ? "" : "s"} · ${esc(p.status)}${p.precision === "approx" ? " · approximate location" : ""}</p>
    <div class="sources">${sourcesHtml}</div>
  </div>`;
}

async function loadSources(id, layer) {
  try {
    const d = await getJSON(`/api/events/${id}`);
    const seen = new Set();
    const html = d.observations.filter((o) => !seen.has(o.url) && seen.add(o.url)).map((o) =>
      `<a href="${esc(o.url)}" target="_blank" rel="noopener noreferrer">${esc(o.domain)}: ${esc(o.source_title || o.url)}</a>
       <div class="quote">“${esc(o.evidence)}”</div>`).join("");
    layer.setPopupContent(popupHtml(d.properties, html || "<em>no sources</em>"));
  } catch {
    layer.setPopupContent(popupHtml(state.features.get(id)?.feature.properties ?? {}, "<em>could not load sources</em>"));
  }
}

function visible(p) {
  if (p.status === "expired") return false;
  if (!state.types.has(p.type)) return false;
  return state.status === "both" || state.status === p.status;
}

function flash(layer) {
  const el = layer.getElement?.();
  if (!el) return;
  el.classList.remove("flash");
  void el.getBoundingClientRect(); // restart the animation
  el.classList.add("flash");
  setTimeout(() => el.classList.remove("flash"), 2000);
}

function upsert(f, animate) {
  const prev = state.features.get(f.id);
  if (f.properties.status === "expired" || !f.geometry) {
    if (prev) {
      const el = prev.layer.getElement?.();
      if (el) el.classList.add("fade-out");
      setTimeout(() => prev.layer.remove(), 1000);
      state.features.delete(f.id);
    }
    return;
  }
  if (prev) prev.layer.remove();
  const layer = makeLayer(f);
  state.features.set(f.id, { feature: f, layer, flashedAt: animate ? Date.now() : 0 });
  if (visible(f.properties)) {
    layer.addTo(state.map);
    if (animate) flash(layer);
  }
}

function applyFilters() {
  for (const { feature, layer } of state.features.values()) {
    if (visible(feature.properties)) layer.addTo(state.map);
    else layer.remove();
  }
  renderList();
}

// ---------- sidebar ----------

function renderFilters() {
  $("type-filters").innerHTML = Object.entries(TYPES).filter(([k]) => k !== "detour").map(([k, t]) =>
    `<label><input type="checkbox" value="${k}" checked><span class="sw" style="background:${t.color}"></span>${t.label}</label>`).join("");
  $("type-filters").addEventListener("change", (e) => {
    const on = e.target.checked;
    const keys = e.target.value === "lane_closure" ? ["lane_closure", "detour"] : [e.target.value];
    for (const k of keys) on ? state.types.add(k) : state.types.delete(k);
    applyFilters();
  });
  document.querySelectorAll("input[name=status]").forEach((r) => r.addEventListener("change", (e) => {
    state.status = e.target.value;
    applyFilters();
  }));
}

function listItem({ feature: f, flashedAt }) {
  const p = f.properties;
  const fresh = flashedAt && Date.now() - flashedAt < 2000 ? "flash" : "";
  return `<li data-id="${f.id}" class="${fresh}" style="--c:${(TYPES[p.type] || TYPES.other).color}">
    <div class="ev-title">${p.status === "scheduled" ? "🕒 " : ""}${esc(p.title)}</div>
    <div class="ev-meta">${esc(fmtWindow(p))} · <span class="badge ${p.confidenceLabel}">${p.confidenceLabel}</span> · ${p.source_count} src</div>
  </li>`;
}

function renderList() {
  const items = [...state.features.values()].filter((x) => visible(x.feature.properties))
    .sort((a, b) => b.feature.properties.severity - a.feature.properties.severity
      || b.feature.properties.confidence - a.feature.properties.confidence);
  const mapped = items.filter((x) => x.feature.properties.precision !== "approx");
  const approx = items.filter((x) => x.feature.properties.precision === "approx");
  $("events").innerHTML = mapped.map(listItem).join("") || "<li class=empty>No events yet. The agent is scanning…</li>";
  $("approx").innerHTML = approx.map(listItem).join("");
  $("event-count").textContent = `(${mapped.length})`;
  $("approx-count").textContent = `(${approx.length})`;
}

function onListClick(e) {
  const li = e.target.closest("li[data-id]");
  const entry = li && state.features.get(Number(li.dataset.id));
  if (!entry) return;
  const { layer } = entry;
  if (layer.getBounds) state.map.flyToBounds(layer.getBounds(), { maxZoom: 16 });
  else state.map.flyTo(layer.getLatLng(), 15);
  state.map.once("moveend", () => layer.openPopup());
}

function renderRuns({ runs, current }) {
  $("feed").innerHTML = runs.map((r) => {
    const zone = esc(r.zone_name || r.zone_id);
    const t = `<time>${new Intl.DateTimeFormat("en-US", { timeZone: state.area.timezone, hour: "numeric", minute: "2-digit" }).format(new Date(r.started_at))}</time>`;
    if (r.status === "running") return `<li class="running">${t}🔎 Scanning ${zone}…${r.tavily_calls ? ` ${r.tavily_calls} searches` : ""}</li>`;
    if (r.status === "error") return `<li class="error">${t}⚠️ ${zone}: ${esc(r.message)}</li>`;
    if (r.status === "skipped_budget") return `<li class="error">${t}⏸ ${zone}: Tavily budget reached</li>`;
    return `<li>${t}✅ ${zone}: ${esc(r.message)}</li>`;
  }).join("");
  for (const [id, c] of state.zoneCircles) c.getElement()?.classList.toggle("zone-scanning", id === current.zoneId);
  $("scan-now").disabled = Boolean(current.runId);
  $("scan-now").textContent = current.runId ? "Scanning…" : "Scan now";
}

// ---------- polling ----------

async function poll() {
  try {
    const [changes, runs] = await Promise.all([
      getJSON(`/api/changes?since=${state.cursor}`),
      getJSON("/api/runs?limit=5"),
    ]);
    state.cursor = changes.cursor;
    for (const f of changes.events) upsert(f, true);
    if (changes.events.length) renderList();
    renderRuns(runs);
    state.lastOk = Date.now();
  } catch (err) {
    console.warn("poll failed", err);
  }
  setTimeout(poll, POLL_MS);
}

function tickClock() {
  const live = state.lastOk && Date.now() - state.lastOk < POLL_MS * 3;
  $("updated").textContent = state.lastOk ? `last updated ${ago(new Date(state.lastOk).toISOString())}` : "connecting…";
  document.querySelector(".dot").classList.toggle("off", !live);
}

async function init() {
  state.area = await getJSON("/api/area");
  $("area-name").textContent = `— ${state.area.name.split(",")[0]}`;
  state.map = L.map("map").setView(state.area.center, state.area.zoom);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(state.map);
  for (const z of state.area.zones) {
    if (z.id === "countywide") continue; // a 30 km ring would just cover the whole county
    const c = L.circle(z.center, { radius: z.radiusKm * 1000, color: "#1f5eff", weight: 1, opacity: 0.25, fill: false, interactive: false })
      .addTo(state.map);
    state.zoneCircles.set(z.id, c);
  }

  renderFilters();
  $("events").addEventListener("click", onListClick);
  $("approx").addEventListener("click", onListClick);
  $("scan-now").addEventListener("click", async () => {
    $("scan-now").disabled = true;
    try {
      await getJSON("/api/scan", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    } catch (err) {
      if (err.status !== 409) alert(`Scan failed: ${err.message}`);
    }
  });

  const initial = await getJSON("/api/events?status=active,scheduled");
  state.cursor = initial.cursor;
  for (const f of initial.features) upsert(f, false);
  renderList();
  poll();
  setInterval(tickClock, 1000);
}

init().catch((err) => {
  console.error(err);
  $("updated").textContent = `failed to load: ${err.message}`;
});
