import { useEffect, useRef } from "react";

import { apiPath } from "../api";
import { clock, shortDate, weekday } from "../format";
import type { Model, Release } from "../types";
import { Icon } from "./Icon";

interface ReleaseActionsProps {
  releases: Release[];
  release: Release;
  date: string;
  model: Model;
  onRelease: (id: string) => void;
}

export function ReleaseActions({ releases, release, date, model, onRelease }: ReleaseActionsProps) {
  const menu = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);

  useEffect(() => {
    function closeOnOutsideClick(event: PointerEvent) {
      const details = menu.current;
      if (details?.open && event.target instanceof Node && !details.contains(event.target)) details.open = false;
    }

    function closeOnEscape(event: KeyboardEvent) {
      const details = menu.current;
      if (event.key === "Escape" && details?.open) {
        details.open = false;
        trigger.current?.focus();
      }
    }

    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, []);

  return (
    <div className="heading-actions">
      <label className="select-shell release-select">
        <span className="field-prefix" aria-hidden="true">Выпуск</span>
        <span className="sr-only">Выпуск прогноза</span>
        <select value={release.id} onChange={(event) => onRelease(event.currentTarget.value)}>
          {releases.map((item) => (
            <option value={item.id} key={item.id}>
              {shortDate(item.issued_at)} · {clock(item.issued_at)} МСК{item.revision > 1 && ` · ред. ${item.revision}`}
            </option>
          ))}
        </select>
        <Icon name="chevron-down" />
      </label>
      <details className="export-menu" ref={menu}>
        <summary className="button button-primary" ref={trigger}>
          <Icon name="download" />Экспорт<Icon name="chevron-down" />
        </summary>
        <div className="menu export-options">
          {[
            { id: "day", label: `За ${shortDate(date)}`, range: { date } as Record<string, string> },
            { id: "release", label: "За весь выпуск", range: {} },
          ].map((scope) => (
            <div className="export-group" key={scope.id} role="group" aria-label={scope.label}>
              <span className="export-group-label">{scope.label}</span>
              <div className="export-formats">
                {(["csv", "geojson"] as const).map((format) => (
                  <a
                    key={format}
                    aria-label={`${format === "csv" ? "CSV" : "GeoJSON"} · ${scope.label}`}
                    href={apiPath("export", { release: release.id, model, format, ...scope.range })}
                    onClick={() => { if (menu.current) menu.current.open = false; }}
                  >
                    {format === "csv" ? "CSV" : "GeoJSON"}
                  </a>
                ))}
              </div>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}

interface ForecastControlsProps {
  dates: string[];
  date: string;
  model: Model;
  onDate: (date: string) => void;
  onModel: (model: Model) => void;
}

export function ForecastControls({ dates, date, model, onDate, onModel }: ForecastControlsProps) {
  return (
    <div className="toolbar">
      <div className="date-group">
        <span className="toolbar-label">Дата прогноза</span>
        <div className="date-controls" role="group" aria-label="Целевые сутки">
          {dates.map((value) => (
            <button className="date-button" aria-pressed={date === value} key={value} onClick={() => onDate(value)}>
              <strong>{shortDate(value)}</strong><span>{weekday(value)}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="model-group">
        <span className="toolbar-label">Модель</span>
        <label className="select-shell">
          <span className="sr-only">Модель прогноза</span>
          <select
            value={model}
            onChange={(event) => onModel(event.currentTarget.value === "m1" ? "m1" : "m2")}
          >
            <option value="m2">M2 · Пуассоновская</option>
            <option value="m1">M1 · Фиксированная</option>
          </select>
          <Icon name="chevron-down" />
        </label>
      </div>
    </div>
  );
}
