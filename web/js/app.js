import { ForecastMap } from "./map.js";
import { band, clock, escape, hydrateIcons, select, selectAll, shortDate } from "./ui.js";
import { datesMarkup, evaluationMarkup, metricsMarkup, rankingMarkup, releasesMarkup, segmentMarkup } from "./views.js";

const state = {
  page: "map", releases: [], release: null, model: "m2", date: null,
  selected: null, filter: "all", coverage: "common", features: [], evaluation: null,
};
const cache = new Map();
let requestNumber = 0;
const map = new ForecastMap(select("#map"), selectSegment, (zoomedIn, zoomedOut) => {
  select("#map-zoom-in").disabled = zoomedIn;
  select("#map-zoom-out").disabled = zoomedOut;
});

async function api(path) {
  if (cache.has(path)) return cache.get(path);
  const response = await fetch(path);
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || "Сервис расчёта недоступен.");
  }
  const data = await response.json();
  cache.set(path, data);
  return data;
}

function query(params) {
  return new URLSearchParams(params).toString();
}

function showError(error) {
  select("#error").hidden = false;
  select("#error-text").textContent = error.message || "Не удалось загрузить прогноз.";
}

function selectRelease(id) {
  const release = state.releases.find((item) => item.id === id);
  if (!release) return;
  state.release = release;
  state.date = release.target_dates[0];
  state.selected = null;
  state.filter = "all";
  map.reset();
}

function setPage() {
  const route = location.hash.slice(1);
  state.page = ["models", "releases"].includes(route) ? route : "map";
  for (const link of selectAll(".navigation a")) {
    if (link.dataset.page === state.page) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
}

function filterFeatures(features) {
  if (state.filter === "high") {
    return features.filter(({ properties }) => band(properties.expected_crashes) === "high");
  }
  if (state.filter === "issues") {
    return features.filter(({ properties }) => properties.status !== "ok");
  }
  return features;
}

function renderDay() {
  const current = state.features.filter(({ properties }) => properties.date === state.date);
  const available = filterFeatures(current).sort(
    (one, two) => (two.properties.expected_crashes ?? -1) - (one.properties.expected_crashes ?? -1)
      || one.properties.name.localeCompare(two.properties.name, "ru"),
  );
  if (!available.some(({ properties }) => properties.segment_id === state.selected)) {
    state.selected = available[0]?.properties.segment_id ?? null;
  }

  for (const button of selectAll("[data-date]")) {
    button.setAttribute("aria-pressed", button.dataset.date === state.date);
  }
  for (const button of selectAll("[data-filter]")) {
    button.setAttribute("aria-pressed", button.dataset.filter === state.filter);
  }

  const list = select("#ranking");
  const previousScroll = list.scrollTop;
  list.innerHTML = rankingMarkup(available, state.selected);
  list.scrollTop = previousScroll;
  select("#segment-count").textContent = available.length;
  select("#metrics").innerHTML = metricsMarkup(current);
  select("#map-subtitle").textContent = `${state.release.place} · ${shortDate(state.date)} · ${state.model.toUpperCase()}`;

  const series = state.features.filter(({ properties }) => properties.segment_id === state.selected)
    .map(({ properties }) => properties);
  select("#segment-card").innerHTML = segmentMarkup(series, state.date);
  map.setFeatures(available, state.selected, state.release.mode === "demo");
}

function renderForecast() {
  const release = state.release;
  select("#place").textContent = release.place;
  select("#release-select").innerHTML = state.releases.map((item) => `
    <option value="${escape(item.id)}">${shortDate(item.issued_at)} · ${clock(item.issued_at)} МСК${item.revision > 1 ? ` · ред. ${item.revision}` : ""}</option>
  `).join("");
  select("#release-select").value = release.id;
  select("#model").value = state.model;
  select("#dates").innerHTML = datesMarkup(release.target_dates, state.date);
  select("#map-source").textContent = release.mode === "demo" ? "Схема · масштаб условный" : "Геометрия входного снимка";
  select("#map-footer").innerHTML = [
    `Сеть · ${escape(release.network_version)}`,
    `История ДТП по ${shortDate(release.history_through)}`,
    `Метеовыпуск · ${escape(release.weather_run || "отсутствует")}`,
  ].map((line) => `<span>${line}</span>`).join("");
  for (const format of ["csv", "geojson"]) {
    select(`#export-${format}`).href = `/api/export?${query({ release: release.id, model: state.model, format })}`;
  }
  renderDay();
}

function selectSegment(segmentId) {
  state.selected = segmentId;
  renderDay();
}

async function update() {
  const active = ++requestNumber;
  setPage();
  select("#loading").hidden = false;
  select("#error").hidden = true;
  try {
    if (!state.releases.length) {
      const data = await api("/api/releases");
      if (active !== requestNumber) return;
      state.releases = data.releases;
      if (!state.releases.length) throw new Error("В сервисе ещё нет выпусков.");
      selectRelease(state.releases[0].id);
    }
    const { page, release, model } = state;
    if (page === "models") {
      const evaluation = await api(`/api/evaluation?${query({ release: release.id })}`);
      if (active !== requestNumber) return;
      state.evaluation = evaluation;
    } else if (page === "map") {
      const { features } = await api(`/api/forecast?${query({ release: release.id, model })}`);
      if (active !== requestNumber) return;
      state.features = features;
    }

    for (const section of selectAll("main > section")) section.hidden = section.id !== `page-${page}`;
    select("#mode").hidden = false;
    select("#mode-text").textContent = release.mode === "demo" ? "Демо-данные" : "Локальные данные";
    if (page === "map") renderForecast();
    if (page === "models") select("#evaluation").innerHTML = evaluationMarkup(state.evaluation, release, state.coverage);
    if (page === "releases") select("#release-list").innerHTML = releasesMarkup(state.releases, release.id);
  } catch (error) {
    if (active === requestNumber) {
      for (const section of selectAll("main > section")) section.hidden = true;
      showError(error);
    }
  } finally {
    if (active === requestNumber) select("#loading").hidden = true;
  }
}

select("#dates").addEventListener("click", (event) => {
  const button = event.target.closest("[data-date]");
  if (!button) return;
  state.date = button.dataset.date;
  renderDay();
});
select("#model").addEventListener("change", (event) => {
  state.model = event.target.value;
  update();
});
select("#release-select").addEventListener("change", (event) => {
  selectRelease(event.target.value);
  update();
});
select("#ranking").addEventListener("click", (event) => {
  const button = event.target.closest("[data-segment]");
  if (!button) return;
  selectSegment(button.dataset.segment);
  const active = selectAll("[data-segment]").find((item) => item.dataset.segment === state.selected);
  active?.focus({ preventScroll: true });
});
select(".ranking-controls").addEventListener("click", (event) => {
  const button = event.target.closest("[data-filter]");
  if (!button) return;
  state.filter = button.dataset.filter;
  select("#ranking").scrollTop = 0;
  renderDay();
});
select("#evaluation").addEventListener("click", (event) => {
  const button = event.target.closest("[data-coverage]");
  if (!button) return;
  state.coverage = button.dataset.coverage;
  select("#evaluation").innerHTML = evaluationMarkup(state.evaluation, state.release, state.coverage);
  select(`[data-coverage="${state.coverage}"]`)?.focus();
});
select("#release-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-release]");
  if (!button) return;
  selectRelease(button.dataset.release);
  location.hash = "map";
});
select("#map-reset").addEventListener("click", () => map.reset());
select("#map-zoom-in").addEventListener("click", () => map.changeZoom(1.3));
select("#map-zoom-out").addEventListener("click", () => map.changeZoom(1 / 1.3));
select("#retry").addEventListener("click", () => update());
select("#export-menu").addEventListener("click", (event) => {
  if (event.target.closest("a")) select("#export-menu").open = false;
});
document.addEventListener("click", (event) => {
  if (!event.target.closest("#export-menu")) select("#export-menu").open = false;
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && select("#export-menu").open) {
    select("#export-menu").open = false;
    select("#export-menu summary").focus();
  }
});
window.addEventListener("hashchange", () => {
  update();
  window.scrollTo(0, 0);
});

hydrateIcons();
update();
