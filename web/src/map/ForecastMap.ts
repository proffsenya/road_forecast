import { landColor, moscowBounds, onScreen, project } from "./basemap";
import type { MapTransform, MoscowBasemap } from "./basemap";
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

function mapFrame(network: ForecastFeature[]) {
  const points = network.flatMap((feature) => feature.geometry.coordinates);
  if (!points.length) {
    const [west, south, east, north] = moscowBounds;
    points.push([west, south], [east, north]);
  }
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (const point of points) {
    const [x, y] = project(point);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  return { center: [(left + right) / 2, (top + bottom) / 2], width: right - left, height: bottom - top };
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
  private background: MoscowBasemap | null = null;
  private features: ForecastFeature[] = [];
  private network: ForecastFeature[] = [];
  private frame = mapFrame([]);
  private display: Route[] = [];
  private highlighted: string | null = null;
  private drag: Drag | null = null;
  private offset: Point = [0, 0];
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

  setBasemap(background: MoscowBasemap | null) {
    this.background = background;
    this.draw();
  }

  setFeatures(features: ForecastFeature[], network: ForecastFeature[], highlighted: string | null) {
    if (network !== this.network) {
      this.network = network;
      this.frame = mapFrame(network);
    }
    this.features = features;
    this.highlighted = highlighted;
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

    const padding = Math.min(48, width * .12, height * .12);
    const scale = Math.min(
      (width - padding * 2) / Math.max(.002, this.frame.width),
      (height - padding * 2) / Math.max(.002, this.frame.height),
    ) * this.zoom;
    const transform: MapTransform = {
      width, height, scale,
      left: width / 2 - this.frame.center[0] * scale + this.offset[0],
      top: height / 2 - this.frame.center[1] * scale + this.offset[1],
    };
    ctx.fillStyle = landColor;
    ctx.fillRect(0, 0, width, height);
    if (this.background) {
      this.background.draw(ctx, transform, this.zoom);
    } else {
      ctx.strokeStyle = "#dce6ee";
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
      const points = feature.geometry.coordinates.map((point) => onScreen(project(point), transform));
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
    ctx.lineWidth = selected ? 8 : 5.4;
    ctx.strokeStyle = selected ? "#275db5" : "#f9fcff";
    ctx.stroke();
    if (selected) {
      ctx.lineWidth = 6.1;
      ctx.strokeStyle = "#fff";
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
    ctx.font = '700 11px "Avenir Next", system-ui, sans-serif';
    const text = `${props.segment_id}  ·  ${score(props.expected_crashes)}`;
    const width = ctx.measureText(text).width + 16;
    const left = Math.max(5, Math.min(this.width - width - 5, x - width / 2));
    const top = Math.max(7, y - 38);
    ctx.beginPath();
    ctx.moveTo(x, y - 3);
    ctx.lineTo(x, top + 24);
    ctx.strokeStyle = "#275db5";
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = "#275db5";
    ctx.fillRect(left, top, width, 24);
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#fff";
    ctx.fillText(text, left + 8, top + 12);
    ctx.textBaseline = "alphabetic";
  }
}
