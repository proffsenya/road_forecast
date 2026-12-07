import type { Point } from "../types";

type RoadKind = "major" | "collector" | "street" | "pedestrian";
type Bounds = [west: number, south: number, east: number, north: number];

interface MoscowExtract {
  roads: [id: number, kind: RoadKind, name: string, coordinates: Point[]][];
  parks: Point[][][];
  water: Point[][][];
  rivers: Point[][];
  places: [name: string, coordinates: Point][];
}

interface Label {
  name: string;
  center: Point;
  angle: number;
  rank: number;
  length: number;
}

export interface MapTransform {
  scale: number;
  left: number;
  top: number;
  width: number;
  height: number;
}

export const moscowBounds: Bounds = [37.493, 55.709, 37.680, 55.784];
export const landColor = "#edf2f6";

const roadKinds: RoadKind[] = ["pedestrian", "street", "collector", "major"];
const roadWidths: Record<RoadKind, number> = {
  pedestrian: .9, street: 1.35, collector: 2.1, major: 3.15,
};

let mapRequest: Promise<MoscowBasemap> | undefined;

export function loadMoscowBasemap() {
  mapRequest ??= fetch("/maps/moscow.json").then(async (response) => {
    if (!response.ok) throw new Error("Не удалось загрузить карту Москвы.");
    return new MoscowBasemap(await response.json() as MoscowExtract);
  }).catch((error) => {
    mapRequest = undefined;
    throw error;
  });
  return mapRequest;
}

export function withinMoscow([longitude, latitude]: Point) {
  const [west, south, east, north] = moscowBounds;
  return west <= longitude && longitude <= east && south <= latitude && latitude <= north;
}

// Store projected positions in longitude-degree units with Y increasing southward.
export function project([longitude, latitude]: Point): Point {
  const radians = Math.max(-85.051129, Math.min(85.051129, latitude)) * Math.PI / 180;
  return [longitude, -180 / Math.PI * Math.log(Math.tan(Math.PI / 4 + radians / 2))];
}

export function onScreen([x, y]: Point, { scale, left, top }: MapTransform): Point {
  return [left + x * scale, top + y * scale];
}

function addPath(path: Path2D, points: Point[], close = false) {
  path.moveTo(...points[0]);
  for (let index = 1; index < points.length; index += 1) path.lineTo(...points[index]);
  if (close) path.closePath();
}

function polygonPath(polygons: Point[][][]) {
  const shape = new Path2D();
  for (const rings of polygons) {
    for (const [index, ring] of rings.entries()) {
      const points = ring.map(project);
      const [originX, originY] = points[0];
      let area = 0;
      for (let edge = 1; edge < points.length; edge += 1) {
        const [x, y] = points[edge - 1];
        const [nextX, nextY] = points[edge];
        area += (x - originX) * (nextY - originY) - (y - originY) * (nextX - originX);
      }
      // Opposite winding cuts out holes while overlapping areas stay filled.
      if ((area > 0) !== (index === 0)) points.reverse();
      addPath(shape, points, true);
    }
  }
  return shape;
}

function roadLabel(name: string, points: Point[], rank: number): Label | undefined {
  const lengths = points.slice(1).map(([x, y], index) => Math.hypot(x - points[index][0], y - points[index][1]));
  const length = lengths.reduce((sum, edge) => sum + edge, 0);
  if (!length) return;
  let remaining = length / 2;
  for (const [index, edge] of lengths.entries()) {
    if (remaining > edge || !edge) {
      remaining -= edge;
      continue;
    }
    const [x, y] = points[index];
    const [toX, toY] = points[index + 1];
    const center: Point = [x + (toX - x) * remaining / edge, y + (toY - y) * remaining / edge];
    let angle = Math.atan2(toY - y, toX - x);
    if (angle > Math.PI / 2) angle -= Math.PI;
    if (angle < -Math.PI / 2) angle += Math.PI;
    return { name, center, angle, rank, length };
  }
}

export class MoscowBasemap {
  private readonly water: Path2D;
  private readonly parks: Path2D;
  private readonly rivers = new Path2D();
  private readonly roads: Record<RoadKind, Path2D> = {
    major: new Path2D(), collector: new Path2D(), street: new Path2D(), pedestrian: new Path2D(),
  };
  private readonly labels: Label[] = [];

  constructor(data: MoscowExtract) {
    this.water = polygonPath(data.water);
    this.parks = polygonPath(data.parks);
    for (const line of data.rivers) addPath(this.rivers, line.map(project));
    for (const [, kind, name, coordinates] of data.roads) {
      const points = coordinates.map(project);
      addPath(this.roads[kind], points);
      const label = name && roadLabel(name, points, roadKinds.indexOf(kind));
      if (label) this.labels.push(label);
    }
    for (const [name, coordinates] of data.places) {
      this.labels.push({ name, center: project(coordinates), angle: 0, rank: 4, length: 0 });
    }
    this.labels.sort((a, b) => b.rank - a.rank || b.length - a.length);
  }

  draw(ctx: CanvasRenderingContext2D, transform: MapTransform, zoom: number) {
    const { scale, left, top } = transform;
    ctx.save();
    ctx.translate(left, top);
    ctx.scale(scale, scale);
    ctx.fillStyle = "#dce9e2";
    ctx.fill(this.parks);
    ctx.fillStyle = "#cddfec";
    ctx.fill(this.water);
    ctx.strokeStyle = "#cddfec";
    ctx.lineWidth = 1.8 / scale;
    ctx.stroke(this.rivers);

    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    for (const kind of roadKinds) {
      if (kind === "pedestrian" && zoom < 1.6) continue;
      const width = roadWidths[kind] * Math.min(1.5, zoom);
      ctx.strokeStyle = kind === "major" ? "#c2d0dd" : "#d7e1e9";
      ctx.lineWidth = (width + .8) / scale;
      ctx.stroke(this.roads[kind]);
      ctx.strokeStyle = kind === "pedestrian" ? "#e8f0f5" : "#fcfdff";
      ctx.lineWidth = width / scale;
      ctx.stroke(this.roads[kind]);
    }
    ctx.restore();
    this.drawLabels(ctx, transform, zoom);
  }

  private drawLabels(ctx: CanvasRenderingContext2D, transform: MapTransform, zoom: number) {
    const { width, height, scale } = transform;
    const positions: Bounds[] = [];
    const names = new Set<string>();
    const max = Math.ceil(width * height / 7300);
    const minRank = zoom >= 1.5 ? 0 : 1;
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const label of this.labels) {
      if (positions.length >= max) break;
      if (label.rank < minRank || names.has(label.name)) continue;
      const [x, y] = onScreen(label.center, transform);
      const place = label.rank === 4;
      ctx.font = `${place ? "600 12px" : "500 10px"} "Avenir Next", system-ui, sans-serif`;
      const textWidth = ctx.measureText(label.name).width;
      if (!place && label.length * scale < Math.min(45, textWidth * .52)) continue;

      const angle = Math.max(-Math.PI / 3, Math.min(Math.PI / 3, label.angle));
      const halfWidth = (textWidth * Math.abs(Math.cos(angle)) + 11 * Math.abs(Math.sin(angle))) / 2 + 4;
      const halfHeight = (textWidth * Math.abs(Math.sin(angle)) + 11 * Math.abs(Math.cos(angle))) / 2 + 3;
      const box: Bounds = [x - halfWidth, y - halfHeight, x + halfWidth, y + halfHeight];
      const [a, b, c, d] = box;
      if (a < 5 || b < 4 || c > width - 5 || d > height - 4) continue;
      if (positions.some(([left, top, right, bottom]) => left <= c && right >= a && top <= d && bottom >= b)) continue;

      positions.push(box);
      names.add(label.name);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.strokeStyle = "#f8fbfd";
      ctx.lineWidth = 2.5;
      ctx.lineJoin = "round";
      ctx.strokeText(label.name, 0, 0);
      ctx.fillStyle = place ? "#455d70" : "#53687b";
      ctx.fillText(label.name, 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }
}
