const icons = {
  brand: '<path d="M3 17c4-2 5-6 8-8l8-4M5 21c4-2 6-5 9-8l7-3M3 8l4 1m9 10 4 1"/><path d="m11 15 1.5-1.5m2.5-2.3 1.4-.7" stroke-width="1.35"/>',
  map: '<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Zm6-3v15m6-12v15"/>',
  chart: '<path d="M4 4v16h16M9 15v-3m5 3V8m5 7V5"/>',
  stack: '<rect x="4" y="4" width="16" height="8" rx="1.5"/><path d="M4 15h16M4 19h16m-12-11h2"/>',
  pin: '<path d="M19 10c0 5-7 10-7 10S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  calendar: '<rect x="4" y="6" width="16" height="14" rx="2"/><path d="M8 4v4m8-4v4M4 11h16"/>',
  download: '<path d="M12 4v11m-4-4 4 4 4-4M5 16v4h14v-4"/>',
  "chevron-down": '<path d="m6 9 6 6 6-6"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5ZM3 12l9 5 9-5M3 16l9 5 9-5"/>',
  locate: '<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.5"/><path d="M12 3v3m0 12v3M3 12h3m12 0h3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  info: '<circle cx="12" cy="12" r="8"/><path d="M12 11v5m0-8h.01"/>',
  activity: '<path d="M3 13h4l3-6 4 11 3-5h4"/>',
  flag: '<path d="M5 21V4m0 1c5-4 8 3 14 0v10c-6 3-9-4-14 0"/>',
  check: '<circle cx="12" cy="12" r="8"/><path d="m8.5 12 2.3 2.3 4.5-4.7"/>',
  arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
};

export function icon(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
}

export function hydrateIcons(root = document) {
  for (const element of root.querySelectorAll("[data-icon]")) {
    element.innerHTML = icon(element.dataset.icon);
  }
}

export const select = (selector) => document.querySelector(selector);
export const selectAll = (selector) => [...document.querySelectorAll(selector)];

export function escape(text) {
  return String(text ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

const numberFormats = new Map();
export function number(value, digits = 2) {
  if (value === null || value === undefined) return "—";
  if (!numberFormats.has(digits)) {
    numberFormats.set(digits, new Intl.NumberFormat("ru-RU", { minimumFractionDigits: digits, maximumFractionDigits: digits }));
  }
  return numberFormats.get(digits).format(value);
}

function dateFormat(value, options) {
  return new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", ...options })
    .format(new Date(value.length === 10 ? value + "T12:00:00+03:00" : value));
}

export const shortDate = (value) => dateFormat(value, { day: "numeric", month: "short" }).replace(".", "");
export const wholeDate = (value) => dateFormat(value, { day: "numeric", month: "long", year: "numeric" });
export const weekday = (value) => dateFormat(value, { weekday: "short" }).replace(".", "");
export const clock = (value) => dateFormat(value, { hour: "2-digit", minute: "2-digit" });

export const routeColors = {
  high: "#c44931", medium: "#b47823", low: "#2b7d6a", unavailable: "#687782",
};

export function band(value) {
  if (value === null) return "unavailable";
  if (value >= 0.2) return "high";
  if (value >= 0.08) return "medium";
  return "low";
}

export const statuses = {
  ok: "Штатный расчёт", partial: "Неполные данные", stale: "Устарело", invalid: "Недопустимые данные",
};

export const reasons = {
  missing_length: "В исходных данных отсутствует длина участка.",
  invalid_length: "Длина участка должна быть положительной.",
  weather_missing: "Недостаточно почасовых данных метеопрогноза.",
  weather_fallback: "Для часов с пропусками использована нейтральная погодная поправка.",
  weather_stale: "На момент расчёта доступен только устаревший метеопрогноз.",
  invalid_weather: "В выпуске метеопрогноза есть недопустимые значения.",
  invalid_forecast: "Модель вернула недопустимый результат.",
};

export function score(value) {
  if (value === null) return "—";
  return number(value, value > 0 && (value < 0.01 || (value < 0.08 && value >= 0.075) || (value < 0.2 && value >= 0.195)) ? 3 : 2);
}

export const roadClasses = { arterial: "Магистраль", collector: "Районная улица", local: "Местная улица" };
