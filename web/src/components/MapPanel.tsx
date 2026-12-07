import { useEffect, useRef, useState } from "react";

import { Icon } from "./Icon";
import { ForecastMap } from "../map/ForecastMap";
import { loadMoscowBasemap, withinMoscow } from "../map/basemap";
import type { ForecastFeature } from "../types";

interface MapPanelProps {
  subtitle: string;
  features: ForecastFeature[];
  network: ForecastFeature[];
  activeSegment: string | null;
  demo: boolean;
  onSelect: (segment: string) => void;
}

export function MapPanel({ subtitle, features, network, activeSegment, demo, onSelect }: MapPanelProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<ForecastMap | null>(null);
  const [zoomInDisabled, setZoomInDisabled] = useState(false);
  const [zoomOutDisabled, setZoomOutDisabled] = useState(false);
  const [basemapStatus, setBasemapStatus] = useState<"loading" | "ready" | "unavailable">("loading");
  const coverMoscow = demo || (network.length > 0
    && network.every((feature) => feature.geometry.coordinates.every(withinMoscow)));

  useEffect(() => {
    if (!canvas.current) return;
    const map = new ForecastMap(canvas.current, onSelect, (zoomedIn, zoomedOut) => {
      setZoomInDisabled(zoomedIn);
      setZoomOutDisabled(zoomedOut);
    });
    view.current = map;
    return () => {
      view.current = null;
      map.destroy();
    };
  }, [onSelect]);

  useEffect(() => {
    let active = true;
    setBasemapStatus("loading");
    view.current?.setBasemap(null);
    if (!coverMoscow) return;

    loadMoscowBasemap().then((basemap) => {
      if (!active) return;
      view.current?.setBasemap(basemap);
      setBasemapStatus("ready");
    }).catch(() => {
      if (active) setBasemapStatus("unavailable");
    });
    return () => { active = false; };
  }, [coverMoscow, onSelect]);

  useEffect(() => {
    view.current?.setFeatures(features, network, activeSegment);
  }, [features, network, activeSegment, onSelect]);

  return (
    <section className="map-card" aria-labelledby="map-heading">
      <div className="card-heading map-heading">
        <h2 id="map-heading">Дорожная сеть</h2><p>{subtitle}</p>
      </div>
      <div className="map-wrap">
        <canvas ref={canvas} aria-label="Карта дорожных участков. Для выбора с клавиатуры используйте список участков рядом." />
        <span className="map-north" title="Север вверху" aria-hidden="true">С</span>
        <div className="map-controls" role="group" aria-label="Управление картой">
          <button aria-label="Приблизить" title="Приблизить" disabled={zoomInDisabled} onClick={() => view.current?.changeZoom(1.3)}>
            <Icon name="plus" />
          </button>
          <button aria-label="Отдалить" title="Отдалить" disabled={zoomOutDisabled} onClick={() => view.current?.changeZoom(1 / 1.3)}>
            <Icon name="minus" />
          </button>
          <button aria-label="Исходный вид" title="Исходный вид" onClick={() => view.current?.reset()}>
            <Icon name="locate" />
          </button>
        </div>
      </div>
      <div className="map-foot">
        <div className="map-legend" aria-label="Легенда карты, ДТП на участок за сутки">
          <span><i className="legend-stroke high" />≥ 0,20</span>
          <span><i className="legend-stroke medium" />0,08–0,19</span>
          <span><i className="legend-stroke low" />&lt; 0,08</span>
          <span><i className="legend-stroke unavailable" />Нет оценки</span>
        </div>
        {coverMoscow && basemapStatus === "ready" ? (
          <a className="map-source" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
            © OpenStreetMap contributors
          </a>
        ) : <span className="map-source" role="status">{
          !coverMoscow ? "Геометрия входного снимка"
            : basemapStatus === "unavailable" ? "Подложка Москвы недоступна" : "Загружается карта Москвы…"
        }</span>}
      </div>
    </section>
  );
}
