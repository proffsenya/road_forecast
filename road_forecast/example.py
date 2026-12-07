"""Small, synthetic snapshot illustrating the browser and CLI import format."""

from datetime import timedelta

from .demo import NETWORK_VERSION, RELEASE_DAY, demo_event_point, demo_segments, forecast_day
from .domain import at_hour
from .preparation import days_between


def snapshot_example():
    first = RELEASE_DAY - timedelta(days=11)
    last = RELEASE_DAY - timedelta(days=2)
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
        "dataset": "snapshot-example-2",
        "network_version": NETWORK_VERSION,
        "place": "Москва",
        "synthetic": True,
        "revision": 1,
        "released_at": at_hour(RELEASE_DAY, 9).isoformat(),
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
                "available_at": at_hour(first + timedelta(days=index * 3 + 2), 4).isoformat(),
                "coordinates": demo_event_point(segment),
                "injuries": True,
            }
            for index, segment in enumerate(segments)
        ],
        "coverage": [
            {
                "segment_id": segment.id,
                "date": day.isoformat(),
                "available_at": at_hour(day + timedelta(days=2), 4).isoformat(),
            }
            for day in days_between(first, last) for segment in segments
        ],
        "history_weather": weather_rows(days_between(first, last), lambda day: 1),
        "weather_runs": [{
            "id": "WX-EXAMPLE",
            "available_at": at_hour(RELEASE_DAY, 7).isoformat(),
            "hours": weather_rows(
                days_between(RELEASE_DAY + timedelta(days=1), RELEASE_DAY + timedelta(days=7)),
                lambda day: (day - RELEASE_DAY).days,
            ),
        }],
    }
