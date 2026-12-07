import { useMemo, useState } from "react";

import { apiPath, useApi } from "../api";
import { ForecastControls, ReleaseActions } from "../components/ForecastControls";
import { ForecastMetrics, SegmentDetails, SegmentRanking, filterRoutes } from "../components/ForecastDetails";
import type { SegmentFilter } from "../components/ForecastDetails";
import { Icon } from "../components/Icon";
import { MapPanel } from "../components/MapPanel";
import { RequestNotice } from "../components/RequestNotice";
import { shortDate } from "../format";
import type { Forecast, ForecastFeature, Model, Release } from "../types";

interface ForecastPageProps {
  hidden: boolean;
  release: Release;
  releases: Release[];
  model: Model;
  onModel: (model: Model) => void;
  onRelease: (id: string) => void;
}

const emptyFeatures: ForecastFeature[] = [];

export function ForecastPage({ hidden, release, releases, model, onModel, onRelease }: ForecastPageProps) {
  return (
    <section hidden={hidden}>
      <div className="heading">
        <div>
          <p className="context"><Icon name="pin" /><span>{release.place}</span><span className="slash">/</span> Модуль № 3</p>
          <h1>Прогноз аварийности</h1>
          <p className="intro">Ожидаемое число ДТП с пострадавшими по дорожным участкам.</p>
        </div>
        <ReleaseActions releases={releases} release={release} model={model} onRelease={onRelease} />
      </div>
      <ForecastView key={release.id} release={release} model={model} onModel={onModel} />
    </section>
  );
}

function ForecastView({ release, model, onModel }: Pick<ForecastPageProps, "release" | "model" | "onModel">) {
  const [date, setDate] = useState(release.target_dates[0]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<SegmentFilter>("all");
  const [selected, setSelected] = useState<string | null>(null);

  const request = useApi<Forecast>(apiPath("forecast", { release: release.id, model }));
  const features = request.status === "ready" ? request.data.features : emptyFeatures;
  const current = useMemo(() => features.filter(({ properties }) => properties.date === date), [features, date]);
  const filtered = useMemo(() => filterRoutes(current, filter, query), [current, filter, query]);

  const active = filtered.some(({ properties }) => properties.segment_id === selected)
    ? selected
    : filtered[0]?.properties.segment_id ?? null;
  const history = features.flatMap(({ properties }) => properties.segment_id === active ? [properties] : []);

  function selectChartDate(nextDate: string) {
    const selectedFeature = features.find(({ properties }) => properties.segment_id === active && properties.date === nextDate);
    if (selectedFeature && !filterRoutes([selectedFeature], filter, "").length) setFilter("all");
    setSelected(active);
    setDate(nextDate);
  }


  return (
    <>
      <ForecastControls dates={release.target_dates} date={date} model={model} onDate={setDate} onModel={onModel} />

      {request.status === "loading" && <RequestNotice />}
      {request.status === "error" && <RequestNotice message={request.message} onRetry={request.retry} />}

      <div hidden={request.status !== "ready"}>
        <ForecastMetrics features={current} />
        <div className="map-grid">
          <MapPanel
            subtitle={`${release.place} · ${shortDate(date)} · ${model.toUpperCase()}`}
            features={filtered} network={current} activeSegment={active} demo={release.mode === "demo"} onSelect={setSelected}
          />
          <SegmentRanking
            features={filtered} activeSegment={active} filter={filter} query={query}
            onQuery={setQuery} onFilter={setFilter} onSelect={setSelected}
          />
        </div>
        <SegmentDetails history={history} date={date} onDate={selectChartDate} />
        <footer className="footer">
          <span>Сеть · {release.network_version}</span>
          <span>История ДТП по {shortDate(release.history_through)}</span>
          <span>Метеовыпуск · {release.weather_run || "отсутствует"}</span>
        </footer>
      </div>
    </>
  );
}
