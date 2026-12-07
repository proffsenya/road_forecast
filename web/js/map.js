import { basePadding, demoBounds, demoView, makeBasemap } from "./basemap.js";
import { band, routeColors, score } from "./ui.js";

const MAX_ZOOM = 3.4;
const MIN_ZOOM = .75;

function pointDistance(x, y, start, end) {
  const [firstX, firstY] = start;
  const dx = end[0] - firstX;
  const dy = end[1] - firstY;
  const square = dx * dx + dy * dy;
  const part = square ? Math.max(0, Math.min(1, ((x - firstX) * dx + (y - firstY) * dy) / square)) : 0;
  return Math.hypot(firstX + part * dx - x, firstY + part * dy - y);
}

export class ForecastMap {
  constructor(canvas, onSelect, onZoom) {
    this.canvas = canvas;
    this.context = canvas.getContext("2d");
    this.onSelect = onSelect;
    this.onZoom = onZoom;
    this.features = [];
    this.zoom = 1;
    this.offset = [0, 0];
    this.background = makeBasemap();

    new ResizeObserver(() => this.draw()).observe(canvas);
    canvas.addEventListener("pointerdown", (event) => this.start(event));
    canvas.addEventListener("pointermove", (event) => this.move(event));
    canvas.addEventListener("pointerup", (event) => this.end(event));
    canvas.addEventListener("pointercancel", () => this.cancel());
    canvas.addEventListener("wheel", (event) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const point = this.eventPoint(event);
      this.changeZoom(event.deltaY < 0 ? 1.16 : 1 / 1.16, point);
    }, { passive: false });
  }

  setFeatures(features, highlighted, demo) {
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

  changeZoom(factor, center = [this.width / 2, this.height / 2]) {
    const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.zoom * factor));
    const ratio = next / this.zoom;
    this.offset = this.offset.map((part, axis) => {
      const middle = (axis === 0 ? this.width : this.height) / 2;
      return center[axis] - middle - (center[axis] - middle - part) * ratio;
    });
    this.zoom = next;
    this.draw();
  }

  eventPoint(event) {
    const rect = this.canvas.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top];
  }

  start(event) {
    if (event.button !== 0) return;
    this.drag = { id: event.pointerId, start: this.eventPoint(event), offset: this.offset, moved: false };
    this.canvas.setPointerCapture(event.pointerId);
  }

  move(event) {
    const point = this.eventPoint(event);
    if (!this.drag) {
      this.canvas.classList.toggle("selectable", Boolean(this.findRoute(point)));
      return;
    }
    const delta = point.map((value, index) => value - this.drag.start[index]);
    if (Math.hypot(...delta) < 4 && !this.drag.moved) return;
    this.drag.moved = true;
    this.canvas.classList.add("dragging");
    this.offset = this.drag.offset.map((value, index) => value + delta[index]);
    this.draw();
  }

  cancel() {
    this.drag = null;
    this.canvas.classList.remove("dragging");
  }

  end(event) {
    if (!this.drag) return;
    const clicked = !this.drag.moved && this.findRoute(this.eventPoint(event));
    this.cancel();
    if (clicked) this.onSelect(clicked.properties.segment_id);
  }

  findRoute([x, y]) {
    let distance = 12;
    let best = null;
    for (const route of this.display ?? []) {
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

  projection() {
    const points = this.features.flatMap((feature) => feature.geometry.coordinates);
    if (this.demo || points.length === 0) {
      const [west, south, east, north] = demoBounds;
      return ([lon, lat]) => [(lon - west) / (east - west) * demoView[0], (north - lat) / (north - south) * demoView[1]];
    }
    const west = Math.min(...points.map(([lon]) => lon));
    const east = Math.max(...points.map(([lon]) => lon));
    const south = Math.min(...points.map(([, lat]) => lat));
    const north = Math.max(...points.map(([, lat]) => lat));
    const middleLat = (north + south) / 2;
    const cosine = Math.cos(middleLat * Math.PI / 180);
    const scale = Math.min(855 / Math.max((east - west) * cosine, 1e-8), 390 / Math.max(north - south, 1e-8));
    return ([lon, lat]) => [470 + (lon - (west + east) / 2) * cosine * scale, 280 + (middleLat - lat) * scale];
  }

  draw() {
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
    ctx.fillStyle = "#e8ecee";
    ctx.fillRect(0, 0, width, height);
    if (this.demo) {
      ctx.drawImage(this.background, left, top - basePadding * scale, demoView[0] * scale, (demoView[1] + 2 * basePadding) * scale);
    } else {
      ctx.strokeStyle = "#dce4e7";
      for (let x = 0; x < width; x += 28) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke();
      }
      for (let y = 0; y < height; y += 28) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke();
      }
    }

    const project = this.projection();
    const previous = [];
    let selected = null;
    for (const feature of this.features) {
      const points = feature.geometry.coordinates.map(project).map(([x, y]) => [left + x * scale, top + y * scale]);
      const route = { points, feature };
      if (this.highlighted === feature.properties.segment_id) selected = route;
      else previous.push(route);
    }
    this.display = selected ? [...previous, selected] : previous;
    for (const route of this.display) this.drawRoute(route, route === selected);
    if (selected) this.drawLabel(selected);
  }

  drawRoute(route, selected) {
    const { context: ctx } = this;
    const value = route.feature.properties.expected_crashes;
    const category = band(value);
    ctx.beginPath();
    route.points.forEach(([x, y], index) => index === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y));
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = selected ? 10 : 6.5;
    ctx.strokeStyle = "#ffffffed";
    ctx.stroke();
    ctx.lineWidth = selected ? 6 : 3.7;
    ctx.strokeStyle = routeColors[category];
    ctx.setLineDash(value === null ? [5, 4] : []);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  drawLabel(route) {
    const { context: ctx } = this;
    const props = route.feature.properties;
    const [x, y] = route.points[Math.floor(route.points.length / 2)];
    if (x < 0 || x > this.width || y < 12 || y > this.height - 18) return;
    ctx.font = "600 11px -apple-system, sans-serif";
    const text = `${props.segment_id}  ·  ${score(props.expected_crashes)}`;
    const width = ctx.measureText(text).width + 16;
    const left = Math.max(5, Math.min(this.width - width - 5, x - width / 2));
    const top = Math.max(7, y - 38);
    ctx.beginPath();
    ctx.moveTo(x, y - 3);
    ctx.lineTo(x, top + 24);
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(left, top, width, 24, 5);
    ctx.fillStyle = "#20343b";
    ctx.fill();
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#fff";
    ctx.fillText(text, left + 8, top + 12);
  }
}
