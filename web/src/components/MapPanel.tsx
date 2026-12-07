import { useEffect, useRef, useState } from "react";

import { Icon } from "./Icon";
import { ForecastMap } from "../map/ForecastMap";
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
    view.current?.setFeatures(features, network, activeSegment, demo);
  }, [features, network, activeSegment, demo, onSelect]);

  return (
    <section className="card map-card" aria-labelledby="map-heading">
      <div className="card-heading">
        <div><h2 id="map-heading">Дорожная сеть</h2><p>{subtitle}</p></div>
        <button className="button button-quiet" title="Вернуть исходный вид" onClick={() => view.current?.reset()}>
          <Icon name="locate" /><span>Исходный вид</span>
        </button>
      </div>
      <div className="map-wrap">
        <canvas ref={canvas} aria-label="Схема дорожных участков. Для выбора с клавиатуры используйте список участков рядом." />
        <div className="map-controls" role="group" aria-label="Масштаб карты">
          <button aria-label="Приблизить" title="Приблизить" disabled={zoomInDisabled} onClick={() => view.current?.changeZoom(1.3)}>
            <Icon name="plus" />
          </button>
          <button aria-label="Отдалить" title="Отдалить" disabled={zoomOutDisabled} onClick={() => view.current?.changeZoom(1 / 1.3)}>
            <Icon name="minus" />
          </button>
        </div>
        <div className="map-legend">
          <span><i className="legend-stroke high" />≥ 0,20</span>
          <span><i className="legend-stroke medium" />0,08–0,19</span>
          <span><i className="legend-stroke low" />&lt; 0,08</span>
          <span><i className="legend-stroke unavailable" />Нет оценки</span>
        </div>
        <span className="map-source">{demo ? "Схема · масштаб условный" : "Геометрия входного снимка"}</span>
      </div>
    </section>
  );
}
