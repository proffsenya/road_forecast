import { basePadding, demoBounds, demoView, drawCaptions, landColor, makeBasemap } from "./basemap";
import { band, routeColors, score } from "../format";

import type { ForecastFeature, Point } from "../types";

const MAX_ZOOM = 3.4;
const MIN_ZOOM = .75;

function pointDistance(x: number, y: number, start: Point, end: Point) {
  const [firstX, firstY] = start;
  const dx = end[0] - firstX;
  const dy = end[1] - firstY;
  const square = dx * dx + dy * dy;
  const part = square ? Math.max(0, Math.min(1, ((x - firstX) * dx + (y - firstY) * dy) / square)) : 0;
  return Math.hypot(firstX + part * dx - x, firstY + part * dy - y);
}

function projection(network: ForecastFeature[], demo: boolean): (point: Point) => Point {
  if (demo || network.length === 0) {
    const [west, south, east, north] = demoBounds;
    return ([lon, lat]) => [(lon - west) / (east - west) * demoView[0], (north - lat) / (north - south) * demoView[1]];
  }
  let west = Infinity;
  let east = -Infinity;
  let south = Infinity;
  let north = -Infinity;
  for (const feature of network) {
    for (const [lon, lat] of feature.geometry.coordinates) {
      west = Math.min(west, lon);
      east = Math.max(east, lon);
      south = Math.min(south, lat);
      north = Math.max(north, lat);
    }
  }
  const middleLat = (north + south) / 2;
  const cosine = Math.cos(middleLat * Math.PI / 180);
  const scale = Math.min(855 / Math.max((east - west) * cosine, 1e-8), 390 / Math.max(north - south, 1e-8));
  return ([lon, lat]) => [470 + (lon - (west + east) / 2) * cosine * scale, 280 + (middleLat - lat) * scale];
}

interface Route {
  points: Point[];
  feature: ForecastFeature;
}

interface Drag {
  id: number;
  start: Point;
  offset: Point;
  moved: boolean;
}

export class ForecastMap {
  private readonly context: CanvasRenderingContext2D;
  private readonly observer: ResizeObserver;
  private readonly lifetime = new AbortController();
  private background: HTMLCanvasElement | null = null;
  private features: ForecastFeature[] = [];
  private network: ForecastFeature[] = [];
  private project = projection([], false);
  private display: Route[] = [];
  private highlighted: string | null = null;
  private drag: Drag | null = null;
  private offset: Point = [0, 0];
  private demo = false;
  private zoom = 1;
  private width = 0;
  private height = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly onSelect: (id: string) => void,
    private readonly onZoom: (zoomedIn: boolean, zoomedOut: boolean) => void,
  ) {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Отрисовка карты недоступна.");
    this.context = context;
    const { signal } = this.lifetime;
    this.observer = new ResizeObserver(() => this.draw());
    this.observer.observe(canvas);
    canvas.addEventListener("pointerdown", (event) => this.start(event), { signal });
    canvas.addEventListener("pointermove", (event) => this.move(event), { signal });
    canvas.addEventListener("pointerup", (event) => this.end(event), { signal });
    canvas.addEventListener("pointercancel", () => this.cancel(), { signal });
    canvas.addEventListener("lostpointercapture", () => this.cancel(), { signal });
    canvas.addEventListener("wheel", (event) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      this.changeZoom(event.deltaY < 0 ? 1.16 : 1 / 1.16, this.eventPoint(event));
    }, { passive: false, signal });
  }

  destroy() {
    this.observer.disconnect();
    this.lifetime.abort();
    this.cancel();
  }

  setFeatures(features: ForecastFeature[], network: ForecastFeature[], highlighted: string | null, demo: boolean) {
    if (network !== this.network || demo !== this.demo) {
      this.network = network;
      this.project = projection(network, demo);
    }
    this.features = features;
    this.highlighted = highlighted;
    this.demo = demo;
    this.draw();
  }

  reset() {
    this.offset = [0, 0];
    this.zoom = 1;
    this.draw();
  }

  changeZoom(factor: number, center: Point = [this.width / 2, this.height / 2]) {
    const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.zoom * factor));
    const ratio = next / this.zoom;
    const [x, y] = this.offset;
    const [anchorX, anchorY] = center;
    const dx = anchorX - this.width / 2;
    const dy = anchorY - this.height / 2;
    this.offset = [dx - (dx - x) * ratio, dy - (dy - y) * ratio];
    this.zoom = next;
    this.draw();
  }

  private eventPoint(event: MouseEvent): Point {
    const rect = this.canvas.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top];
  }

  private start(event: PointerEvent) {
    if (event.button !== 0 || this.drag) return;
    this.drag = { id: event.pointerId, start: this.eventPoint(event), offset: this.offset, moved: false };
    this.canvas.setPointerCapture(event.pointerId);
  }

  private move(event: PointerEvent) {
    if (this.drag && event.pointerId !== this.drag.id) return;
    const point = this.eventPoint(event);
    if (!this.drag) {
      this.canvas.classList.toggle("selectable", Boolean(this.findRoute(point)));
      return;
    }
    const dx = point[0] - this.drag.start[0];
    const dy = point[1] - this.drag.start[1];
    if (Math.hypot(dx, dy) < 4 && !this.drag.moved) return;
    this.drag.moved = true;
    this.canvas.classList.add("dragging");
    this.offset = [this.drag.offset[0] + dx, this.drag.offset[1] + dy];
    this.draw();
  }

  private cancel() {
    this.drag = null;
    this.canvas.classList.remove("dragging");
  }

  private end(event: PointerEvent) {
    if (!this.drag || event.pointerId !== this.drag.id) return;
    const clicked = !this.drag.moved && this.findRoute(this.eventPoint(event));
    this.cancel();
    if (clicked) this.onSelect(clicked.properties.segment_id);
  }

  private findRoute([x, y]: Point) {
    let distance = 12;
    let best = null;
    for (const route of this.display) {
      for (let index = 1; index < route.points.length; index += 1) {
        const current = pointDistance(x, y, route.points[index - 1], route.points[index]);
        if (current < distance) {
          distance = current;
          best = route.feature;
        }
      }
    }
    return best;
  }

  private draw() {
    const { canvas, context: ctx } = this;
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return;
    this.width = width;
    this.height = height;
    this.onZoom(this.zoom >= MAX_ZOOM, this.zoom <= MIN_ZOOM);

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const scale = Math.min(width / 920, height / 431) * this.zoom;
    const left = (width - demoView[0] * scale) / 2 + this.offset[0];
    const top = (height - demoView[1] * scale) / 2 + this.offset[1];
    ctx.fillStyle = landColor;
    ctx.fillRect(0, 0, width, height);
    if (this.demo) {
      this.background ??= makeBasemap();
      ctx.drawImage(this.background, left, top - basePadding * scale, demoView[0] * scale, (demoView[1] + 2 * basePadding) * scale);
      drawCaptions(ctx, left, top, scale, width);
    } else {
      ctx.strokeStyle = "#dedfd2";
      for (let x = 0; x < width; x += 28) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke();
      }
      for (let y = 0; y < height; y += 28) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke();
      }
    }

    const previous: Route[] = [];
    let selected: Route | null = null;
    for (const feature of this.features) {
      const points = feature.geometry.coordinates.map(this.project).map(([x, y]): Point => [left + x * scale, top + y * scale]);
      const route = { points, feature };
      if (this.highlighted === feature.properties.segment_id) selected = route;
      else previous.push(route);
    }
    this.display = selected ? [...previous, selected] : previous;
    for (const route of this.display) this.drawRoute(route, route === selected);
    if (selected) this.drawLabel(selected);
  }

  private drawRoute(route: Route, selected: boolean) {
    const { context: ctx } = this;
    const value = route.feature.properties.expected_crashes;
    const category = band(value);
    ctx.beginPath();
    route.points.forEach(([x, y], index) => index === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y));
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = selected ? 8.5 : 5.4;
    ctx.strokeStyle = selected ? "#22333e" : "#fffdf6";
    ctx.stroke();
    if (selected) {
      ctx.lineWidth = 6.2;
      ctx.strokeStyle = "#fffdf6";
      ctx.stroke();
    }
    ctx.lineWidth = selected ? 4.1 : 3.1;
    ctx.strokeStyle = routeColors[category];
    ctx.setLineDash(value === null ? [5, 4] : []);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  private drawLabel(route: Route) {
    const { context: ctx } = this;
    const props = route.feature.properties;
    const [x, y] = route.points[Math.floor(route.points.length / 2)];
    if (x < 0 || x > this.width || y < 12 || y > this.height - 18) return;
    ctx.font = '700 11px "PT Mono", monospace';
    const text = `${props.segment_id}  ·  ${score(props.expected_crashes)}`;
    const width = ctx.measureText(text).width + 16;
    const left = Math.max(5, Math.min(this.width - width - 5, x - width / 2));
    const top = Math.max(7, y - 38);
    ctx.beginPath();
    ctx.moveTo(x, y - 3);
    ctx.lineTo(x, top + 24);
    ctx.strokeStyle = "#22333e";
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = "#f8edcd";
    ctx.fillRect(left, top, width, 24);
    ctx.strokeRect(left, top, width, 24);
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#22333e";
    ctx.fillText(text, left + 8, top + 12);
    ctx.textBaseline = "alphabetic";
  }
}
