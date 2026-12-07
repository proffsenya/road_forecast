"""Load a normalized input snapshot from a local GIS adapter."""

import json
from datetime import date
from pathlib import Path

from .domain import ROAD_CLASSES, Event, Segment, Snapshot, Weather, WeatherRun, local_timestamp
from .preparation import prepare_history


def coordinates(raw):
    if not isinstance(raw, (list, tuple)) or len(raw) != 2:
        raise ValueError("each position must contain longitude and latitude")
    lon, lat = (float(value) for value in raw)
    if not (-180 <= lon <= 180 and -90 <= lat <= 90):
        raise ValueError(f"position outside WGS84: {raw}")
    return lon, lat


def text_field(item, key, *, optional=False):
    value = item.get(key, "") if optional else item[key]
    if not isinstance(value, str) or (not optional and not value.strip()):
        raise ValueError(f"{key}: ожидается {'строка' if optional else 'непустая строка'}")
    return value


def entries(item, key):
    value = item[key]
    if not isinstance(value, list) or not all(isinstance(entry, dict) for entry in value):
        raise ValueError(f"{key}: ожидается массив объектов")
    return value


def load_segment(item):
    points = tuple(coordinates(point) for point in item["coordinates"])
    road_class = text_field(item, "road_class")
    if len(set(points)) < 2 or road_class not in ROAD_CLASSES:
        raise ValueError(f"invalid segment geometry or class: {item['id']}")
    length = item.get("length_km")
    return Segment(
        text_field(item, "id"), text_field(item, "name"),
        text_field(item, "description", optional=True), text_field(item, "district", optional=True),
        road_class, number_or_invalid(length) if length is not None else None,
        text_field(item, "weather_cell"), points,
    )


def number_or_invalid(value):
    if type(value) not in (int, float):
        return float("nan")
    return float(value)


def weather_hours(items):
    result = {}
    seen = set()
    for item in items:
        stamp = local_timestamp(item["timestamp"])
        if stamp.minute or stamp.second or stamp.microsecond:
            raise ValueError("weather timestamps must start on the hour")
        key = text_field(item, "cell"), stamp
        if key in seen:
            raise ValueError(f"duplicate weather cell/hour: {key}")
        seen.add(key)
        condition, temperature, precipitation = (item.get(field) for field in ("condition", "temperature", "precipitation"))
        if None not in (condition, temperature, precipitation):
            result[key] = Weather(text_field(item, "condition"), number_or_invalid(temperature), number_or_invalid(precipitation))
    return result


def load_snapshot(filename):
    return parse_snapshot(read_snapshot_json(Path(filename).read_bytes()))


def read_snapshot_json(payload):
    return json.loads(payload.decode("utf-8-sig"))


def parse_snapshot(config):
    if not isinstance(config, dict):
        raise ValueError("снимок должен быть объектом JSON")
    released = local_timestamp(config["released_at"])
    first = date.fromisoformat(config["history_from"])
    last = date.fromisoformat(config["history_through"])
    if not (first <= last < released.date()):
        raise ValueError("history dates must end before the release date")

    segments = tuple(load_segment(item) for item in entries(config, "segments"))
    segment_ids = {segment.id for segment in segments}
    if not segments or len(segments) != len(segment_ids):
        raise ValueError("segment IDs must be unique and non-empty")

    events = tuple(Event(
        text_field(item, "id"), local_timestamp(item["occurred_at"]),
        local_timestamp(item["available_at"]), coordinates(item["coordinates"]), item["injuries"],
    ) for item in entries(config, "events"))
    if any(item.available_at < item.occurred_at or type(item.injuries) is not bool for item in events):
        raise ValueError("events must provide a boolean injuries field and valid availability")

    coverage = {}
    for item in entries(config, "coverage"):
        segment_id = text_field(item, "segment_id")
        day = date.fromisoformat(item["date"])
        publication = local_timestamp(item["available_at"])
        if segment_id not in segment_ids or publication.date() <= day:
            raise ValueError("coverage must reference a known segment and be confirmed after the covered day")
        if first <= day <= last:
            key = segment_id, day
            coverage[key] = min(coverage.get(key, publication), publication)

    runs = tuple(WeatherRun(
        text_field(item, "id"), local_timestamp(item["available_at"]), weather_hours(entries(item, "hours"))
    ) for item in entries(config, "weather_runs"))
    if len({run.id for run in runs}) != len(runs):
        raise ValueError("weather run IDs must be unique")
    revision = config["revision"]
    if type(revision) is not int or revision < 1:
        raise ValueError("revision must be a positive integer")

    synthetic = config.get("synthetic", False)
    if not isinstance(synthetic, bool):
        raise ValueError("synthetic: ожидается true или false")

    history = prepare_history(
        segments, events, coverage, weather_hours(entries(config, "history_weather")), last, released,
    )
    if not history:
        raise ValueError("snapshot must contain eligible historical hours with confirmed coverage")
    return Snapshot(
        text_field(config, "dataset"), text_field(config, "network_version"),
        released, revision, first, last, history, segments, runs,
        "example" if synthetic else "local", text_field(config, "place"),
    )
