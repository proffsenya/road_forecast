import { useRef } from "react";

import { band, number, reasons, roadClasses, score, shortDate, statuses } from "../format";
import type { ForecastFeature, Segment } from "../types";
import { Icon } from "./Icon";
import type { IconName } from "./Icon";

export type SegmentFilter = "all" | "high" | "issues";

const filters: Record<SegmentFilter, string> = {
  all: "Все",
  high: "Приоритетные",
  issues: "С замечаниями",
};

function searchTokens(value: string) {
  return value.toLocaleLowerCase("ru").replaceAll("ё", "е").trim().split(/\s+/).filter(Boolean);
}

export function filterRoutes(features: ForecastFeature[], filter: SegmentFilter, query: string) {
  const terms = searchTokens(query);
  return features.filter(({ properties }) => {
    if (terms.length) {
      const values = [properties.name, properties.description, properties.district, properties.segment_id];
      const searchable = searchTokens(values.join(" ")).join(" ");
      if (!terms.every((term) => searchable.includes(term))) return false;
    }
    if (filter === "high") return band(properties.expected_crashes) === "high";
    if (filter === "issues") return properties.status !== "ok";
    return true;
  }).sort((one, two) => (
    (two.properties.expected_crashes ?? -1) - (one.properties.expected_crashes ?? -1)
    || one.properties.name.localeCompare(two.properties.name, "ru")
  ));
}

interface MetricProps {
  title: string;
  icon: IconName;
  kind: string;
  value: string;
  unit?: string;
}

function Metric({ title, icon, kind, value, unit }: MetricProps) {
  return (
    <div className="metric card">
      <Icon name={icon} className={`metric-icon metric-${kind}`} />
      <div>
        <p className="metric-label">{title}</p>
        <strong className="metric-value">{value} {unit && <small>{unit}</small>}</strong>
      </div>
    </div>
  );
}

export function ForecastMetrics({ features }: { features: ForecastFeature[] }) {
  const estimates = features.flatMap(({ properties }) =>
    properties.expected_crashes === null ? [] : [properties.expected_crashes]
  );
  const total = estimates.reduce((sum, value) => sum + value, 0);
  const high = estimates.filter((value) => band(value) === "high").length;

  return (
    <div className="metrics" aria-label="Сводка за выбранные сутки">
      <Metric title="ДТП с пострадавшими" icon="activity" kind="total" value={estimates.length ? score(total) : "—"} unit="ожидаемо" />
      <Metric title="Приоритетные участки" icon="flag" kind="priority" value={number(high, 0)} />
      <Metric title="Участки с оценкой" icon="check" kind="coverage" value={number(estimates.length, 0)} unit={`из ${features.length}`} />
    </div>
  );
}

interface RankingProps {
  features: ForecastFeature[];
  activeSegment: string | null;
  filter: SegmentFilter;
  query: string;
  onQuery: (query: string) => void;
  onFilter: (filter: SegmentFilter) => void;
  onSelect: (segment: string) => void;
}

export function SegmentRanking({ features, activeSegment, filter, query, onQuery, onFilter, onSelect }: RankingProps) {
  const list = useRef<HTMLDivElement>(null);

  return (
    <aside className="card ranking-card" aria-labelledby="ranking-heading">
      <div className="card-heading ranking-header">
        <div><h2 id="ranking-heading">Участки</h2><p>По ожидаемому числу ДТП</p></div>
        <span className="count" aria-live="polite" aria-label={`Найдено участков: ${features.length}`}>{features.length}</span>
      </div>
      <label className="ranking-search">
        <Icon name="search" />
        <span className="sr-only">Поиск участка по улице, району или ID</span>
        <input
          type="search" value={query} placeholder="Улица, район или ID"
          onChange={(event) => {
            if (list.current) list.current.scrollTop = 0;
            onQuery(event.currentTarget.value);
          }}
        />
      </label>
      <div className="ranking-controls" role="group" aria-label="Фильтр участков">
        {(["all", "high", "issues"] as const).map((value) => (
          <button key={value} aria-pressed={filter === value} onClick={() => {
            if (list.current) list.current.scrollTop = 0;
            onFilter(value);
          }}>
            {filters[value]}
          </button>
        ))}
      </div>
      <div className="ranking-list" ref={list}>
        {features.length === 0 && <p className="empty">{query.trim() ? "Ничего не найдено. Проверь запрос и фильтр." : "На выбранную дату участков с таким фильтром нет."}</p>}
        {features.map(({ id, properties: item }) => {
          const category = band(item.expected_crashes);
          return (
            <button
              className="ranking-item"
              key={id}
              aria-pressed={activeSegment === item.segment_id}
              onClick={() => onSelect(item.segment_id)}
            >
              <i className={`route-dot ${category}`} aria-hidden="true" />
              <span>
                <strong>{item.name}</strong>
                <small>{item.description || item.district}{item.status !== "ok" && ` · ${statuses[item.status]}`}</small>
              </span>
              <span className={`route-score ${category}`}>{score(item.expected_crashes)}</span>
            </button>
          );
        })}
      </div>
      <div className="ranking-footer"><Icon name="info" />Значения в ДТП на участок за сутки</div>
    </aside>
  );
}

export function SegmentDetails({ history, date, onDate }: {
  history: Segment[];
  date: string;
  onDate: (date: string) => void;
}) {
  const item = history.find((record) => record.date === date);
  const max = Math.max(0, ...history.map((record) => record.expected_crashes ?? 0));

  return (
    <section className="card segment-card" aria-label="Детали выбранного участка">
      {item ? <>
        <div className="segment-top">
          <div><h2>{item.name}</h2><p>{item.description || item.district}</p></div>
          <span className="tag">{item.segment_id}</span>
        </div>
        <div className="segment-meta">
          <span className={`tag ${item.status}`}>{statuses[item.status]}</span>
          <span className="tag">{roadClasses[item.road_class] ?? item.road_class}</span>
          {item.length_km !== null && <span className="tag">{number(item.length_km)} км</span>}
          <span className="tag">Погода · {item.weather_hours}/24 ч</span>
          {item.temperature !== null && <span className="tag">{number(item.temperature, 1)} °C в среднем</span>}
          {item.precipitation !== null && <span className="tag">{number(item.precipitation, 1)} мм осадков</span>}
        </div>
        <div className="segment-chart-heading">
          <h3>Прогноз на семь суток</h3><span>ДТП на участок за сутки</span>
        </div>
        <div className="segment-days" role="group" aria-label="Прогноз для участка на семь суток">
          {history.map((record) => {
            const value = record.expected_crashes;
            const height = value !== null && max > 0 ? (value / max) * 100 : 0;
            const label = value === null ? "нет оценки" : score(value);
            return (
              <button
                key={record.date} type="button"
                className={`segment-day${record.date === date ? " current" : ""}`}
                aria-label={`${shortDate(record.date)} · ${label} · ${statuses[record.status]}`}
                aria-pressed={record.date === date}
                onClick={() => onDate(record.date)}
              >
                <strong>{score(value)}</strong>
                <span className="segment-bar-track" aria-hidden="true">
                  <span
                    className={`segment-bar ${band(value)}${value === 0 ? " zero" : ""}`}
                    style={{ height: `${height}%` }}
                  />
                </span>
                <span>{shortDate(record.date)}</span>
              </button>
            );
          })}
        </div>
        {item.reason && <p className="segment-issue">{reasons[item.reason] ?? statuses[item.status]}</p>}
      </> : <p className="empty">Выберите участок на карте или в списке.</p>}
    </section>
  );
}
