import json
from datetime import date, timedelta
from functools import lru_cache
from pathlib import Path

import numpy as np

from .domain import Event, Segment, Snapshot, Weather, WeatherRun, at_hour
from .models import period
from .preparation import days_between, prepare_history

FIRST_DAY = date(2026, 5, 1)
RELEASE_DAY = date(2026, 12, 7)
CELLS = ("west", "center", "east")
NETWORK_VERSION = "msk-osm-2026.12.06"
HISTORY_PUBLICATION_LAG = timedelta(days=2, hours=4)


def demo_segments():
    path = Path(__file__).parent / "assets" / "segments.json"
    rows = json.loads(path.read_text(encoding="utf-8"))
    segments = []
    for row in rows:
        row.pop("osm_way_ids")
        row["coordinates"] = tuple(map(tuple, row["coordinates"]))
        segments.append(Segment(**row))
    return tuple(segments)


def demo_event_point(segment):
    index = len(segment.coordinates) // 2
    start_lon, start_lat = segment.coordinates[index - 1]
    end_lon, end_lat = segment.coordinates[index]
    return (start_lon + end_lon) / 2, (start_lat + end_lat) / 2


@lru_cache(maxsize=4_096)
def atmospheric_day(day, cell):
    seed = day.toordinal() * 3 + CELLS.index(cell)
    rng = np.random.default_rng(seed)
    temperature = 8 + 13 * np.cos((day.timetuple().tm_yday - 202) * 2 * np.pi / 365) + rng.normal(0, 2.2)
    wet = rng.random() < 0.45
    fog = not wet and rng.random() < 0.21
    first = int(rng.integers(0, 16))
    last = first + int(rng.integers(5, 23))
    values = []
    for hour in range(24):
        temp = float(temperature + 2.8 * np.cos((hour - 15) * 2 * np.pi / 24))
        condition = "clear"
        rain = 0.0
        if wet and first <= hour < last:
            condition = "snow" if temp < 1 else "rain"
            rain = float(rng.uniform(0.2, 1.5))
        elif fog and hour < 8:
            condition = "fog"
        values.append(Weather(condition, temp, rain))
    return tuple(values)


def forecast_day(day, cell, lead):
    rng = np.random.default_rng(day.toordinal() * 141 + CELLS.index(cell) * 11 + lead)
    hours = []
    for source in atmospheric_day(day, cell):
        condition = source.condition
        if rng.random() < 0.035 * lead:
            condition = "clear" if condition != "clear" else rng.choice(["snow", "rain", "fog"]).item()
        temp = source.temperature + float(rng.normal(0, lead / 5))
        rain = source.precipitation if condition in {"rain", "snow"} else 0.0
        hours.append(Weather(condition, temp, rain))
    return tuple(hours)


def weather_archive():
    last_run_day = RELEASE_DAY - timedelta(days=1)
    for issue in days_between(FIRST_DAY - timedelta(days=7), last_run_day):
        rows = {}
        for lead in range(1, 8):
            day = issue + timedelta(days=lead)
            for cell in CELLS:
                for hour, weather in enumerate(forecast_day(day, cell, lead)):
                    if issue == last_run_day and (
                        (cell == "east" and lead == 1 and hour >= 21)
                        or (cell == "east" and lead == 3 and hour >= 14)
                    ):
                        continue
                    rows[cell, at_hour(day, hour)] = weather
        yield WeatherRun(f"WX-{issue:%Y%m%d}-00", at_hour(issue, 2), rows)


def history_inputs(segments):
    rng = np.random.default_rng(7031)
    rates = {"arterial": 0.0060, "collector": 0.0027, "local": 0.0010}
    weather_effect = {"clear": 1, "rain": 1.59, "fog": 1.94, "snow": 2.31}
    time_effect = {"day": 1, "evening": 1.35, "night": 0.54}
    locations = {segment.id: demo_event_point(segment) for segment in segments}
    events, coverage = [], {}
    last_day = (at_hour(RELEASE_DAY) - HISTORY_PUBLICATION_LAG).date()
    for day in days_between(FIRST_DAY, last_day):
        for segment in segments:
            publication = at_hour(day) + HISTORY_PUBLICATION_LAG
            coverage[segment.id, day] = publication
            for hour, weather in enumerate(atmospheric_day(day, segment.weather_cell)):
                mean = rates[segment.road_class] * segment.length_km * weather_effect[weather.condition]
                mean *= time_effect[period(hour)]
                for _ in range(rng.poisson(mean)):
                    events.append(Event(
                        f"A-{len(events) + 1}", at_hour(day, hour) + timedelta(minutes=17),
                        publication, locations[segment.id], True,
                    ))
    return events, coverage


def demo_snapshots():
    segments = demo_segments()
    events, coverage = history_inputs(segments)
    archive = tuple(weather_archive())
    for day in days_between(RELEASE_DAY - timedelta(days=2), RELEASE_DAY):
        issued_at = at_hour(day)
        cutoff = (issued_at - HISTORY_PUBLICATION_LAG).date()
        training_weather = {
            (cell, stamp): item for run in archive if run.available_at <= issued_at
            for (cell, stamp), item in run.hours.items()
            if stamp.date() == run.available_at.date() + timedelta(days=1)
        }
        history = prepare_history(segments, events, coverage, training_weather, cutoff, issued_at)
        yield Snapshot(
            "moscow-demo-3", NETWORK_VERSION, issued_at, 1, FIRST_DAY, cutoff, history,
            segments, tuple(run for run in archive if run.available_at <= issued_at),
            "demo", "Москва",
        )
