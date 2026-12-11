from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from math import isfinite
from zoneinfo import ZoneInfo

MOSCOW = ZoneInfo("Europe/Moscow")
UNIT = "injury_crashes_per_segment_day"
ROAD_CLASSES = {"arterial", "collector", "local"}
WEATHER = ("clear", "rain", "snow", "fog")
HOURS = range(24)


def at_hour(day: date, hour: int = 0) -> datetime:
    return datetime.combine(day, time(hour), MOSCOW)


def local_timestamp(value: str) -> datetime:
    timestamp = datetime.fromisoformat(value)
    if timestamp.utcoffset() is None:
        raise ValueError("timestamps must include a UTC offset")
    return timestamp.astimezone(MOSCOW)


@dataclass(frozen=True)
class Segment:
    id: str
    name: str
    description: str
    district: str
    road_class: str
    length_km: float | None
    weather_cell: str
    coordinates: tuple[tuple[float, float], ...]

    def input_status(self):
        if self.length_km is None:
            return "partial", "missing_length"
        if not isfinite(self.length_km) or self.length_km <= 0:
            return "invalid", "invalid_length"
        return "ok", None


@dataclass(frozen=True)
class Weather:
    condition: str
    temperature: float
    precipitation: float

    def valid(self):
        return (
            self.condition in WEATHER
            and isfinite(self.temperature)
            and -90 <= self.temperature <= 60
            and isfinite(self.precipitation)
            and self.precipitation >= 0
        )


@dataclass(frozen=True)
class WeatherRun:
    id: str
    available_at: datetime
    hours: dict[tuple[str, datetime], Weather]


@dataclass(frozen=True)
class HistoricalHour:
    segment: Segment
    timestamp: datetime
    weather: Weather
    count: int
    available_at: datetime


@dataclass(frozen=True)
class Event:
    id: str
    occurred_at: datetime
    available_at: datetime
    coordinates: tuple[float, float]
    injuries: bool


@dataclass(frozen=True)
class Snapshot:
    dataset: str
    network_version: str
    released_at: datetime
    revision: int
    history_from: date
    history_through: date
    history: tuple[HistoricalHour, ...]
    segments: tuple[Segment, ...]
    weather_runs: tuple[WeatherRun, ...]
    mode: str
    place: str

    @property
    def release_id(self):
        return f"{self.released_at:%Y%m%dT%H%M%z}-r{self.revision}"

    @property
    def first_target_date(self):
        issue_day = self.released_at.date()
        if self.released_at == at_hour(issue_day):
            return issue_day
        return issue_day + timedelta(days=1)

    @property
    def target_dates(self):
        first = self.first_target_date
        return [first + timedelta(days=offset) for offset in range(7)]

    def issue_for_target(self, target: date, horizon: int) -> datetime:
        reference_target = self.first_target_date + timedelta(days=horizon - 1)
        return self.released_at + (target - reference_target)
