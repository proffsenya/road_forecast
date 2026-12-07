import type { ReleaseMode } from "./types";

const numberFormats = new Map<number, Intl.NumberFormat>();
export function number(value: number | null | undefined, digits = 2) {
  if (value === null || value === undefined) return "—";
  let format = numberFormats.get(digits);
  if (!format) {
    format = new Intl.NumberFormat("ru-RU", { minimumFractionDigits: digits, maximumFractionDigits: digits });
    numberFormats.set(digits, format);
  }
  return format.format(value);
}

function dateFormat(value: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", ...options })
    .format(new Date(value.length === 10 ? value + "T12:00:00+03:00" : value));
}

export const shortDate = (value: string) => dateFormat(value, { day: "numeric", month: "short" }).replace(".", "");
export const wholeDate = (value: string) => dateFormat(value, { day: "numeric", month: "long", year: "numeric" });
export const weekday = (value: string) => dateFormat(value, { weekday: "short" }).replace(".", "");
export const clock = (value: string) => dateFormat(value, { hour: "2-digit", minute: "2-digit" });

export const routeColors = {
  high: "#c44931", medium: "#b47823", low: "#2b7d6a", unavailable: "#687782",
};

export function band(value: number | null) {
  if (value === null) return "unavailable";
  if (value >= 0.2) return "high";
  if (value >= 0.08) return "medium";
  return "low";
}

export const statuses = {
  ok: "Штатный расчёт", partial: "Неполные данные", stale: "Устарело", invalid: "Недопустимые данные",
};

export const reasons: Record<string, string> = {
  missing_length: "В исходных данных отсутствует длина участка.",
  invalid_length: "Длина участка должна быть положительной.",
  weather_missing: "Недостаточно почасовых данных метеопрогноза.",
  weather_fallback: "Для часов с пропусками использована нейтральная погодная поправка.",
  weather_stale: "На момент расчёта доступен только устаревший метеопрогноз.",
  invalid_weather: "В выпуске метеопрогноза есть недопустимые значения.",
  invalid_forecast: "Модель вернула недопустимый результат.",
};

export function score(value: number | null) {
  if (value === null) return "—";
  return number(value, value > 0 && (value < 0.01 || (value < 0.08 && value >= 0.075) || (value < 0.2 && value >= 0.195)) ? 3 : 2);
}

export const roadClasses: Record<string, string> = { arterial: "Магистраль", collector: "Районная улица", local: "Местная улица" };

export const releaseModes: Record<ReleaseMode, string> = {
  demo: "Демо-данные",
  example: "Синтетический пример",
  local: "Локальные данные",
};
