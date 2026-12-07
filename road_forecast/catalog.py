"""Read-only forecast releases and locally persisted snapshot imports."""

from dataclasses import dataclass
from os import link
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Lock

from .inputs import load_snapshot, parse_snapshot, read_snapshot_json
from .models import train
from .service import evaluate, make_release


class DuplicateRelease(ValueError):
    pass


@dataclass(frozen=True)
class ForecastRelease:
    metadata: dict
    records: dict
    segments: dict
    evaluation: dict

    @classmethod
    def from_snapshot(cls, snapshot):
        release, records = make_release(snapshot, train(snapshot.history))
        return cls(release, records, {item.id: item for item in snapshot.segments}, evaluate(snapshot))

    def features(self, model, day=None):
        features = []
        for record in self.records[model]:
            if day and record["date"] != day:
                continue
            segment = self.segments[record["segment_id"]]
            features.append({
                "type": "Feature",
                "id": f'{segment.id}:{record["date"]}',
                "geometry": {"type": "LineString", "coordinates": segment.coordinates},
                "properties": {
                    **record, "name": segment.name, "description": segment.description,
                    "district": segment.district, "road_class": segment.road_class,
                    "length_km": segment.length_km if segment.input_status()[0] == "ok" else None,
                },
            })
        return {"type": "FeatureCollection", "features": features}


def release_order(release):
    return release.metadata["issued_at"], release.metadata["revision"]


class ForecastData:
    def __init__(self, snapshots, *, imports_dir=None):
        self.imports_dir = Path(imports_dir) if imports_dir is not None else None
        self._entries = {}
        self._lock = Lock()
        for snapshot in snapshots:
            if snapshot.release_id in self._entries:
                raise DuplicateRelease(snapshot.release_id)
            self._entries[snapshot.release_id] = ForecastRelease.from_snapshot(snapshot)
        if self.imports_dir is not None:
            for path in sorted(self.imports_dir.glob("*.json")):
                try:
                    snapshot = load_snapshot(path)
                    if snapshot.release_id not in self._entries:
                        self._entries[snapshot.release_id] = ForecastRelease.from_snapshot(snapshot)
                except (ValueError, KeyError, TypeError, OverflowError, RuntimeError) as error:
                    raise ValueError(f"{path.name}: {error}") from error

    def list_releases(self):
        with self._lock:
            return [item.metadata for item in sorted(self._entries.values(), key=release_order, reverse=True)]

    def get(self, key=None):
        with self._lock:
            if key is not None:
                return self._entries.get(key)
            return max(self._entries.values(), key=release_order, default=None)

    def import_snapshot(self, payload):
        if self.imports_dir is None:
            raise RuntimeError("Импорт выпусков отключён.")
        snapshot = parse_snapshot(read_snapshot_json(payload))
        key = snapshot.release_id
        if self.get(key) is not None:
            raise DuplicateRelease(key)

        release = ForecastRelease.from_snapshot(snapshot)
        with self._lock:
            if key in self._entries:
                raise DuplicateRelease(key)
            self.imports_dir.mkdir(parents=True, exist_ok=True)
            with TemporaryDirectory(dir=self.imports_dir) as stage:
                pending = Path(stage) / "snapshot.json"
                pending.write_bytes(payload)
                try:
                    # Publish a complete file without overwriting another process's import.
                    link(pending, self.imports_dir / f"{key}.json")
                except FileExistsError as error:
                    raise DuplicateRelease(key) from error
            self._entries[key] = release
        return release.metadata
