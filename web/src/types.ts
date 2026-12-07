export type Model = "m1" | "m2";
export type Status = "ok" | "partial" | "stale" | "invalid";
export type Coverage = "common" | "full";
export type ReleaseMode = "demo" | "example" | "local";
export type Point = [number, number];

export interface Release {
  id: string;
  revision: number;
  issued_at: string;
  mode: ReleaseMode;
  place: string;
  dataset: string;
  network_version: string;
  history_through: string;
  weather_run: string | null;
  weather_available_at: string | null;
  target_dates: string[];
}

export interface ReleaseCatalog {
  releases: Release[];
  import_enabled: boolean;
}

export interface Segment {
  segment_id: string;
  name: string;
  description: string;
  district: string;
  road_class: string;
  length_km: number | null;
  date: string;
  expected_crashes: number | null;
  status: Status;
  reason: string | null;
  weather_hours: number;
  temperature: number | null;
  precipitation: number | null;
}

export interface ForecastFeature {
  id: string;
  type: "Feature";
  properties: Segment;
  geometry: { type: "LineString"; coordinates: Point[] };
}

export interface Forecast {
  features: ForecastFeature[];
}

export interface ModelMetrics {
  deviance: number;
  mae: number;
  rmse: number;
  observed: number;
  predicted: number;
}

export interface Horizon {
  lead: number;
  sample_size: number;
  full_weather_size: number;
  excluded: number;
  metrics: Partial<Record<Model, ModelMetrics>>;
  full_weather_metrics: Partial<Record<Model, ModelMetrics>>;
}

export interface Evaluation {
  available: boolean;
  first_target: string;
  last_target: string;
  training_end: string;
  horizons: Horizon[];
}
