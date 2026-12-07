from collections import Counter
from datetime import datetime, timedelta
from math import cos, hypot, radians

from .domain import HistoricalHour, Segment, at_hour


def segment_distance(point, coordinates):
    """Local equirectangular distance to a polyline in metres."""
    lon, lat = point
    lon_scale = 111_195 * cos(radians(lat))
    offsets = [((x - lon) * lon_scale, (y - lat) * 111_195) for x, y in coordinates]
    best = float("inf")
    for (x, y), (end_x, end_y) in zip(offsets, offsets[1:]):
        dx, dy = end_x - x, end_y - y
        length_squared = dx * dx + dy * dy
        fraction = min(1, max(0, -(x * dx + y * dy) / length_squared)) if length_squared else 0
        best = min(best, hypot(x + fraction * dx, y + fraction * dy))
    return best


def nearest_segment(point, segments: tuple[Segment, ...], max_distance=40, tie_distance=3):
    matches = sorted(
        (segment_distance(point, segment.coordinates), segment.id)
        for segment in segments
    )
    if not matches or matches[0][0] > max_distance:
        return None
    if len(matches) > 1 and matches[1][0] - matches[0][0] <= tie_distance:
        return None
    return matches[0][1]


def prepare_history(segments, events, coverage, weather, historical_cutoff, released_at: datetime):
    """Construct counts only for hours with confirmed coverage."""
    segment_by_id = {segment.id: segment for segment in segments}
    counts = Counter()
    count_available_at = {}
    seen = set()
    for event in sorted(events, key=lambda item: (item.available_at, item.id)):
        if (
            event.available_at > released_at
            or event.occurred_at.date() > historical_cutoff
            or event.id in seen
        ):
            continue
        seen.add(event.id)
        if not event.injuries:
            continue
        segment_id = nearest_segment(event.coordinates, segments)
        if segment_id is None:
            continue
        hour = event.occurred_at.replace(minute=0, second=0, microsecond=0)
        counts[segment_id, hour] += 1
        count_available_at[segment_id, hour] = event.available_at

    rows = []
    for (segment_id, day), published_at in sorted(coverage.items()):
        segment = segment_by_id[segment_id]
        if day > historical_cutoff or published_at > released_at or segment.input_status()[0] != "ok":
            continue
        for hour in range(24):
            stamp = at_hour(day, hour)
            item = weather.get((segment.weather_cell, stamp))
            if item is not None and item.valid():
                key = segment_id, stamp
                available_at = max(published_at, count_available_at.get(key, published_at))
                rows.append(HistoricalHour(segment, stamp, item, counts[key], available_at))
    return tuple(rows)


def full_days(rows):
    groups = {}
    for row in rows:
        groups.setdefault((row.segment.id, row.timestamp.date()), []).append(row)
    return {
        key: tuple(sorted(group, key=lambda row: row.timestamp))
        for key, group in groups.items()
        if len({row.timestamp for row in group}) == 24
    }


def days_between(first, last):
    for offset in range((last - first).days + 1):
        yield first + timedelta(days=offset)
