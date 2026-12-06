import {
  band, clock, escape, icon, number, reasons, roadClasses, score, shortDate, statuses, weekday, wholeDate,
} from "./ui.js";

export function datesMarkup(dates, activeDate) {
  return dates.map((date) => `
    <button type="button" class="date-button" data-date="${date}" aria-pressed="${date === activeDate}">
      <strong>${shortDate(date)}</strong><span>${weekday(date)}</span>
    </button>`).join("");
}

function metric(title, iconName, kind, value, unit = "") {
  return `<div class="metric card">
    <span class="metric-icon metric-${kind}">${icon(iconName)}</span>
    <div><p class="metric-label">${title}</p><strong class="metric-value">${value} ${unit ? `<small>${unit}</small>` : ""}</strong></div>
  </div>`;
}

export function metricsMarkup(features) {
  const estimates = features.map((feature) => feature.properties.expected_crashes).filter((value) => value !== null);
  const sum = estimates.reduce((total, value) => total + value, 0);
  const high = estimates.filter((value) => band(value) === "high").length;
  return [
    metric("ДТП с пострадавшими", "activity", "total", estimates.length ? score(sum) : "—", "ожидаемо"),
    metric("Приоритетные участки", "flag", "priority", number(high, 0)),
    metric("Участки с оценкой", "check", "coverage", number(estimates.length, 0), `из ${features.length}`),
  ].join("");
}

export function rankingMarkup(features, selected) {
  if (!features.length) return '<p class="empty">На выбранную дату участков с таким фильтром нет.</p>';
  return features.map(({ properties: item }) => {
    const value = item.expected_crashes;
    return `<button class="ranking-item" type="button" data-segment="${escape(item.segment_id)}" aria-pressed="${selected === item.segment_id}">
      <i class="route-dot ${band(value)}" aria-hidden="true"></i>
      <span><strong>${escape(item.name)}</strong><small>${escape(item.description || item.district)}
        ${item.status === "ok" ? "" : ` · ${statuses[item.status]}`}</small></span>
      <span class="route-score ${band(value)}">${score(value)}</span>
    </button>`;
  }).join("");
}

export function segmentMarkup(history, activeDate) {
  if (!history.length) return "<p class='empty'>Выберите участок на карте или в списке.</p>";
  const item = history.find((record) => record.date === activeDate) ?? history[0];
  const tags = [
    `<span class="tag ${item.status}">${statuses[item.status]}</span>`,
    `<span class="tag">${roadClasses[item.road_class]}</span>`,
    item.length_km === null ? "" : `<span class="tag">${number(item.length_km)} км</span>`,
    `<span class="tag">Погода · ${item.weather_hours}/24 ч</span>`,
    item.temperature === null ? "" : `<span class="tag">${number(item.temperature, 1)} °C в среднем</span>`,
    item.precipitation === null ? "" : `<span class="tag">${number(item.precipitation, 1)} мм осадков</span>`,
  ].join("");
  return `
    <div class="segment-top">
      <div><h2>${escape(item.name)}</h2><p>${escape(item.description || item.district)}</p></div>
      <span class="tag">${escape(item.segment_id)}</span>
    </div>
    <div class="segment-meta">${tags}</div>
    <div class="segment-days" aria-label="Прогноз для участка на семь суток">
      ${history.map((record) => `<div class="segment-day ${record.date === activeDate ? "current" : ""}" title="${statuses[record.status]}">
        <span>${shortDate(record.date)}</span><strong>${score(record.expected_crashes)}</strong>
      </div>`).join("")}
    </div>
    ${item.reason ? `<p class="segment-issue">${reasons[item.reason] ?? statuses[item.status]}</p>` : ""}
  `;
}

const numeric = (value, digits = 3) => number(value, digits);

function evaluationCard(horizon, full) {
  const data = full ? horizon.full_weather_metrics : horizon.metrics;
  const count = full ? horizon.full_weather_size : horizon.sample_size;
  const heading = horizon.lead === 1 ? "Первые сутки" : "Седьмые сутки";
  const labels = { m1: "M1 · Фиксированные поправки", m2: "M2 · Пуассоновская регрессия" };
  const best = count ? Math.min(...Object.values(data).map((item) => item.deviance)) : null;
  return `<article class="card eval-card">
    <div class="card-heading"><div><h2>${heading}</h2><p>${count} наблюдений (участок × сутки)${full ? "" : ` · ${horizon.excluded} исключено`}</p></div><span class="tag">+${horizon.lead} сут.</span></div>
    ${count ? `<div class="table-scroll"><table class="table">
      <thead><tr><th scope="col">Модель</th><th scope="col">Девианса</th><th scope="col">MAE</th><th scope="col">RMSE</th></tr></thead>
      <tbody>${Object.entries(data).map(([key, item]) => `<tr>
        <th scope="row">${labels[key]}<small>${numeric(item.predicted, 2)} прогноз · ${item.observed} факт</small></th>
        <td class="${item.deviance === best ? "model-best" : ""}">${numeric(item.deviance)}</td>
        <td>${numeric(item.mae)}</td><td>${numeric(item.rmse)}</td>
      </tr>`).join("")}</tbody>
    </table></div>` : '<p class="empty">Нет общих наблюдений для этого горизонта.</p>'}
  </article>`;
}

export function evaluationMarkup(evaluation, release, coverage) {
  if (!evaluation.available) {
    return '<p class="notice">В этом выпуске отсутствует архив метеопрогнозов для проверки по отложенным датам.</p>';
  }
  return `
    <div class="card">
      <div class="card-heading">
        <div><h2>Проверочный период</h2><p>${wholeDate(evaluation.first_target)} — ${wholeDate(evaluation.last_target)}</p></div>
        <span class="tag">${release.mode === "demo" ? "Синтетическая выборка" : "Локальная выборка"}</span>
      </div>
      <p class="method-note">Обучение до ${wholeDate(evaluation.training_end)} включительно. Меньшая пуассоновская девианса выделена цветом.</p>
    </div>
    <div class="ranking-controls evaluation-group" role="group" aria-label="Выборка для сравнения">
      <button data-coverage="common" aria-pressed="${coverage === "common"}">Общая выборка</button>
      <button data-coverage="full" aria-pressed="${coverage === "full"}">Полные метеоданные</button>
    </div>
    <div class="evaluation-grid">${evaluation.horizons.map((item) => evaluationCard(item, coverage === "full")).join("")}</div>
    ${release.mode === "demo" ? '<p class="method-note">Показатели рассчитаны на синтетических ДТП и метеопрогнозах. Проверка на реальных ДТП запланирована отдельно.</p>' : ""}
  `;
}

export function releasesMarkup(releases, active) {
  return `<div class="card eval-card release-list">
    <div class="card-heading"><div><h2>Журнал расчётов</h2><p>Время выпуска указано по Москве</p></div></div>
    <div class="table-scroll"><table class="table">
      <thead><tr><th scope="col">Выпуск</th><th scope="col">Целевые даты</th><th scope="col">Версия сети</th><th scope="col">Метеовыпуск</th><th scope="col">История до</th><th scope="col"><span class="sr-only">Открыть</span></th></tr></thead>
      <tbody>${releases.map((release) => `<tr>
        <th scope="row">${wholeDate(release.issued_at)} · ${clock(release.issued_at)}<small>${escape(release.id)}${active === release.id ? " · выбран" : ""}</small></th>
        <td>${shortDate(release.target_dates[0])} – ${shortDate(release.target_dates.at(-1))}</td>
        <td>${escape(release.network_version)}<small>${escape(release.dataset)}</small></td>
        <td>${escape(release.weather_run || "—")}<small>${release.weather_available_at ? clock(release.weather_available_at) + " МСК" : ""}</small></td>
        <td>${shortDate(release.history_through)}</td>
        <td><button class="button button-quiet" data-release="${escape(release.id)}">К карте ${icon("arrow")}</button></td>
      </tr>`).join("")}</tbody>
    </table></div>
  </div>`;
}
