"""Small, synthetic snapshot illustrating the browser and CLI import format."""

from datetime import timedelta

from .demo import HISTORY_PUBLICATION_LAG, NETWORK_VERSION, RELEASE_DAY, demo_event_point, demo_segments, forecast_day
from .domain import at_hour
from .preparation import days_between


def snapshot_example():
    issued_at = at_hour(RELEASE_DAY + timedelta(days=1))
    issue_day = issued_at.date()
    first = issue_day - timedelta(days=11)
    last = (issued_at - HISTORY_PUBLICATION_LAG).date()
    weather_day = issue_day - timedelta(days=1)
    segments = demo_segments()[:2]
    cells = sorted({segment.weather_cell for segment in segments})

    def weather_rows(days, lead_for):
        return [
            {
                "cell": cell,
                "timestamp": at_hour(day, hour).isoformat(),
                "condition": weather.condition,
                "temperature": round(weather.temperature, 2),
                "precipitation": round(weather.precipitation, 2),
            }
            for day in days for cell in cells
            for hour, weather in enumerate(forecast_day(day, cell, lead_for(day)))
        ]

    return {
        "dataset": "snapshot-example-3",
        "network_version": NETWORK_VERSION,
        "place": "Москва",
        "synthetic": True,
        "revision": 1,
        "released_at": issued_at.isoformat(),
        "history_from": first.isoformat(),
        "history_through": last.isoformat(),
        "segments": [
            {
                "id": segment.id, "name": segment.name, "description": segment.description,
                "district": segment.district, "road_class": segment.road_class,
                "length_km": segment.length_km, "weather_cell": segment.weather_cell,
                "coordinates": segment.coordinates,
            }
            for segment in segments
        ],
        "events": [
            {
                "id": f"EXAMPLE-{index + 1}",
                "occurred_at": at_hour(first + timedelta(days=index * 3), 18).isoformat(),
                "available_at": (at_hour(first + timedelta(days=index * 3)) + HISTORY_PUBLICATION_LAG).isoformat(),
                "coordinates": demo_event_point(segment),
                "injuries": True,
            }
            for index, segment in enumerate(segments)
        ],
        "coverage": [
            {
                "segment_id": segment.id,
                "date": day.isoformat(),
                "available_at": (at_hour(day) + HISTORY_PUBLICATION_LAG).isoformat(),
            }
            for day in days_between(first, last) for segment in segments
        ],
        "history_weather": weather_rows(days_between(first, last), lambda day: 1),
        "weather_runs": [{
            "id": "WX-EXAMPLE",
            "available_at": at_hour(weather_day, 2).isoformat(),
            "hours": weather_rows(
                days_between(issue_day, issue_day + timedelta(days=6)),
                lambda day: (day - weather_day).days,
            ),
        }],
    }
