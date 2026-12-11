import csv
import io
import json
import unittest
from dataclasses import replace
from datetime import date, timedelta
from http import HTTPStatus
from pathlib import Path
from tempfile import TemporaryDirectory

from road_forecast.demo import demo_event_point, demo_snapshots
from road_forecast.domain import Event, Weather, WeatherRun, at_hour
from road_forecast.catalog import ForecastData
from road_forecast.http import MAX_SNAPSHOT_BYTES, create_handler
from road_forecast.inputs import load_snapshot
from road_forecast.models import fixed_weight, metrics
from road_forecast.preparation import nearest_segment, prepare_history
from road_forecast.service import day_weather, select_run


class BufferedConnection:
    def __init__(self, path, method, headers, payload):
        fields = "".join(f"{key}: {value}\r\n" for key, value in headers.items())
        self.request = io.BytesIO(f"{method} {path} HTTP/1.0\r\nHost: localhost\r\n{fields}\r\n".encode() + payload)
        self.response = io.BytesIO()

    def makefile(self, *_args):
        return self.request

    def sendall(self, payload):
        self.response.write(payload)


class ForecastTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.snapshots = tuple(demo_snapshots())
        cls.data = ForecastData(cls.snapshots)
        cls.forecast = cls.data.get()
        cls.release = cls.forecast.metadata
        cls.key = cls.release["id"]
        cls.segment = cls.snapshots[-1].segments[0]
        cls.day = date.fromisoformat(cls.release["target_dates"][0])
        cls.issue = cls.snapshots[-1].released_at

    def request(self, path, *, data=None, method="GET", headers=None, payload=b"", **handler_options):
        connection = BufferedConnection(path, method, headers or {}, payload)
        handler = create_handler(data or self.data, **handler_options)
        handler.log_message = lambda *_args: None
        handler(connection, ("127.0.0.1", 0), None)
        head, body = connection.response.getvalue().split(b"\r\n\r\n", 1)
        status = int(head.split(b" ", 2)[1])
        return status, head.decode(), body

    def test_release_contract_and_determinism(self):
        releases = self.data.list_releases()
        self.assertEqual([item["issued_at"] for item in releases], [
            "2026-12-07T00:00:00+03:00", "2026-12-06T00:00:00+03:00", "2026-12-05T00:00:00+03:00",
        ])
        self.assertEqual(self.release["target_dates"], [f"2026-12-{day:02d}" for day in range(7, 14)])
        self.assertEqual(self.release["weather_available_at"], "2026-12-06T02:00:00+03:00")
        self.assertEqual(self.release["history_through"], "2026-12-04")
        records = self.forecast.features("m2")["features"]
        self.assertEqual(len(records), 16 * 7)
        self.assertEqual(len({feature["id"] for feature in records}), len(records))
        for feature in records:
            props = feature["properties"]
            self.assertEqual(props["network_version"], self.release["network_version"])
            self.assertEqual(props["release_id"], self.key)
            self.assertEqual(props["issued_at"], self.release["issued_at"])
            self.assertIn(props["horizon"], range(1, 8))
            self.assertEqual(props["date"], self.release["target_dates"][props["horizon"] - 1])
            if props["expected_crashes"] is None:
                self.assertIsNotNone(props["reason"])
            else:
                self.assertGreaterEqual(props["expected_crashes"], 0)
        records_again = ForecastData((self.snapshots[-1],)).get(self.key).features("m2")["features"]
        self.assertEqual(records_again, records)

    def test_historical_issue_times_match_the_forecast_schedule(self):
        snapshot = self.snapshots[-1]
        target = date(2026, 12, 7)
        self.assertEqual(snapshot.issue_for_target(target, 1), at_hour(target))
        self.assertEqual(snapshot.issue_for_target(target, 7), at_hour(date(2026, 12, 1)))

        morning = replace(snapshot, released_at=at_hour(target, 6))
        self.assertEqual(morning.target_dates[0], date(2026, 12, 8))
        self.assertEqual(morning.issue_for_target(target, 1), at_hour(date(2026, 12, 6), 6))
        self.assertEqual(morning.issue_for_target(target, 7), at_hour(date(2026, 11, 30), 6))

    def test_map_and_export_use_same_records(self):
        stem = f"release={self.key.replace('+', '%2B')}&model=m1&date={self.day}"
        status, _, payload = self.request(f"/api/forecast?{stem}")
        self.assertEqual(status, HTTPStatus.OK)
        records = json.loads(payload)["features"]
        self.assertEqual(len(records), 16)
        status, header, payload = self.request(f"/api/export?{stem}&format=geojson")
        self.assertEqual(status, HTTPStatus.OK)
        self.assertIn("application/geo+json", header)
        self.assertEqual(json.loads(payload)["features"], records)
        status, header, payload = self.request(f"/api/export?{stem}&format=csv")
        self.assertEqual(status, HTTPStatus.OK)
        self.assertIn('filename="forecast-2026-12-07-m1-day-2026-12-07.csv"', header)
        entries = list(csv.DictReader(io.StringIO(payload.decode("utf-8-sig"))))
        self.assertEqual([row["segment_id"] for row in entries], [item["properties"]["segment_id"] for item in records])
        status, header, payload = self.request("/api/export?model=m1&format=csv")
        self.assertEqual(status, HTTPStatus.OK)
        self.assertIn('filename="forecast-2026-12-07-m1.csv"', header)
        all_entries = list(csv.DictReader(io.StringIO(payload.decode("utf-8-sig"))))
        self.assertEqual(len(all_entries), 16 * 7)
        self.assertEqual(self.request("/api/forecast?model=unknown")[0], HTTPStatus.BAD_REQUEST)
        self.assertEqual(self.request("/api/forecast?release=missing")[0], HTTPStatus.NOT_FOUND)

    def test_demo_segments_follow_the_bundled_roads(self):
        root = Path(__file__).resolve().parents[1]
        asset = root / "road_forecast" / "assets" / "segments.json"
        basemap = root / "web" / "public" / "maps" / "moscow.json"
        roads = {
            way_id: list(map(tuple, points))
            for way_id, _, _, points in json.loads(basemap.read_text(encoding="utf-8"))["roads"]
        }
        source_ways = {
            row["id"]: row["osm_way_ids"] for row in json.loads(asset.read_text(encoding="utf-8"))
        }
        segments = self.snapshots[-1].segments
        for segment in segments:
            with self.subTest(segment=segment.id):
                road_edges = set()
                for way_id in source_ways[segment.id]:
                    points = roads[way_id]
                    road_edges.update(frozenset(pair) for pair in zip(points, points[1:]))
                coordinates = segment.coordinates
                for pair in zip(coordinates, coordinates[1:]):
                    self.assertIn(frozenset(pair), road_edges)
                self.assertEqual(nearest_segment(demo_event_point(segment), segments), segment.id)

    def test_static_frontend_routes_and_api_without_build(self):
        with TemporaryDirectory() as directory:
            root = Path(directory).resolve()
            status, _, _ = self.request("/", web_root=root)
            self.assertEqual(status, HTTPStatus.SERVICE_UNAVAILABLE)
            self.assertEqual(self.request("/api/health", web_root=root)[0], HTTPStatus.OK)
            (root / "index.html").write_text('<div id="root"></div>', encoding="utf-8")
            (root / "assets").mkdir()
            (root / "assets" / "test.js").write_text('const ready = true;', encoding="utf-8")
            status, headers, body = self.request("/", web_root=root)
            self.assertEqual(status, HTTPStatus.OK)
            self.assertIn("text/html", headers)
            self.assertIn(b'id="root"', body)
            status, headers, _ = self.request("/assets/test.js", web_root=root)
            self.assertEqual(status, HTTPStatus.OK)
            self.assertIn("javascript", headers)
            self.assertEqual(self.request("/src/main.tsx", web_root=root)[0], HTTPStatus.NOT_FOUND)

    def test_snapshot_upload_persists_and_is_reusable_after_restart(self):
        status, headers, payload = self.request("/api/example-snapshot")
        self.assertEqual(status, HTTPStatus.OK)
        self.assertIn("snapshot-example.json", headers)
        self.assertTrue(json.loads(payload)["synthetic"])
        options = {
            "method": "POST",
            "headers": {"Content-Type": "application/json", "Content-Length": str(len(payload))},
            "payload": payload,
        }

        with TemporaryDirectory() as directory:
            imports = Path(directory) / "imports"
            data = ForecastData((), imports_dir=imports)
            status, _, body = self.request("/api/releases", data=data, **options)
            self.assertEqual(status, HTTPStatus.CREATED)
            release = json.loads(body)["release"]
            self.assertEqual(release["mode"], "example")
            self.assertNotIn(release["id"], {item["id"] for item in self.data.list_releases()})
            self.assertEqual(release["issued_at"], "2026-12-08T00:00:00+03:00")
            self.assertEqual(release["target_dates"][0], "2026-12-08")
            self.assertEqual(release["target_dates"][-1], "2026-12-14")
            features = data.get(release["id"]).features("m2")["features"]
            self.assertEqual(len(features), 14)
            self.assertTrue(all(item["properties"]["weather_hours"] == 24 for item in features))
            self.assertEqual(list(imports.glob("*.json"))[0].read_bytes(), payload)
            self.assertEqual(self.request("/api/releases", data=data, **options)[0], HTTPStatus.CONFLICT)

            reopened = ForecastData((), imports_dir=imports)
            self.assertEqual(reopened.list_releases(), [release])
            status, _, body = self.request("/api/forecast", data=reopened)
            self.assertEqual(status, HTTPStatus.OK)
            self.assertEqual(json.loads(body)["release"]["id"], release["id"])

    def test_snapshot_upload_rejects_invalid_requests_before_publishing(self):
        with TemporaryDirectory() as directory:
            data = ForecastData((), imports_dir=Path(directory))
            for content_type, length, body, expected in [
                ("text/plain", 2, b"{}", HTTPStatus.UNSUPPORTED_MEDIA_TYPE),
                ("application/json", MAX_SNAPSHOT_BYTES + 1, b"", HTTPStatus.REQUEST_ENTITY_TOO_LARGE),
                ("application/json", 1, b"{", HTTPStatus.BAD_REQUEST),
                ("application/json", 2, b"{}", HTTPStatus.BAD_REQUEST),
            ]:
                with self.subTest(content_type=content_type, length=length, body=body):
                    status, _, _ = self.request(
                        "/api/releases", data=data, method="POST", payload=body,
                        headers={"Content-Type": content_type, "Content-Length": str(length)},
                    )
                    self.assertEqual(status, expected)
            self.assertEqual(data.list_releases(), [])
            self.assertEqual(list(Path(directory).iterdir()), [])

    def test_weather_cutoff_and_statuses(self):
        clear = Weather("clear", -2, 0)
        hours = {(self.segment.weather_cell, at_hour(self.day, hour)): clear for hour in range(24)}
        ready = WeatherRun("ready", self.issue, hours)
        future = WeatherRun("future", self.issue + timedelta(minutes=1), hours)
        stale = WeatherRun("old", self.issue - timedelta(hours=25), hours)
        self.assertEqual(select_run([stale, ready, future], self.issue), ready)
        self.assertEqual(day_weather(ready, self.segment, self.day, self.issue)[:2], ("ok", None))
        self.assertEqual(day_weather(stale, self.segment, self.day, self.issue)[:2], ("stale", "weather_stale"))
        reduced = WeatherRun("reduced", self.issue, dict(list(hours.items())[:20]))
        partial = day_weather(reduced, self.segment, self.day, self.issue)
        self.assertEqual(partial[:2], ("partial", "weather_fallback"))
        self.assertEqual(partial[2][-1], "unknown")
        self.assertEqual(partial[3:], (20, None, None))
        missing = WeatherRun("missing", self.issue, {})
        self.assertEqual(day_weather(missing, self.segment, self.day, self.issue)[:2], ("partial", "weather_missing"))
        invalid = WeatherRun("invalid", self.issue, {**hours, next(iter(hours)): Weather("clear", 0, -1)})
        self.assertEqual(day_weather(invalid, self.segment, self.day, self.issue)[:2], ("invalid", "invalid_weather"))

    def test_history_deduplicates_and_never_fills_unconfirmed_counts(self):
        segment = self.segment
        day = self.day - timedelta(days=4)
        stamp = at_hour(day, 2)
        available = at_hour(day + timedelta(days=1), 1)
        late = self.issue + timedelta(minutes=1)
        point = segment.coordinates[1]
        weather = Weather("clear", 0, 0)
        event = Event("A", stamp, available, point, True)
        self.assertEqual(nearest_segment(point, (segment,)), segment.id)
        self.assertIsNone(nearest_segment((0, 0), (segment,)))
        rows = prepare_history(
            (segment,), (event, event, Event("B", stamp, late, point, True)),
            {(segment.id, day): available},
            {(segment.weather_cell, stamp): weather, (segment.weather_cell, at_hour(day, 3)): weather,
             (segment.weather_cell, at_hour(day + timedelta(days=1), 2)): weather},
            self.day, self.issue,
        )
        self.assertEqual([row.count for row in rows], [1, 0])
        self.assertEqual(rows[0].available_at, available)

    def test_eval_has_common_and_complete_weather_comparisons(self):
        evaluation = self.forecast.evaluation
        self.assertTrue(evaluation["available"])
        self.assertEqual([item["lead"] for item in evaluation["horizons"]], [1, 7])
        for item in evaluation["horizons"]:
            self.assertEqual(set(item["metrics"]), {"m1", "m2"})
            self.assertEqual(item["metrics"]["m1"]["observed"], item["metrics"]["m2"]["observed"])
            self.assertLessEqual(item["full_weather_size"], item["sample_size"])
        self.assertEqual(metrics([0, 1], [0, 0])["clipped"], 2)
        self.assertAlmostEqual(fixed_weight(2, "snow"), 1.3 * 1.18)

    def test_custom_snapshot_serializes_numeric_zero_and_missing_length(self):
        day = self.day - timedelta(days=4)
        issue_day = self.day - timedelta(days=1)
        segment = {
            "id": "A", "name": "Участок", "road_class": "local", "length_km": 1.2,
            "weather_cell": "1", "coordinates": [[37.5, 55.7], [37.51, 55.71]],
        }
        def weather(date_):
            return [{
                "cell": "1", "timestamp": at_hour(date_, hour).isoformat(), "condition": "clear",
                "temperature": 0, "precipitation": 0,
            } for hour in range(24)]

        case = {
            "dataset": "test", "place": "Тест", "network_version": "v1", "revision": 1,
            "released_at": at_hour(issue_day, 6).isoformat(),
            "history_from": day.isoformat(), "history_through": day.isoformat(),
            "segments": [segment, {**segment, "id": "B", "length_km": None}],
            "events": [],
            "coverage": [{
                "segment_id": "A", "date": day.isoformat(),
                "available_at": at_hour(day + timedelta(days=1)).isoformat(),
            }],
            "history_weather": weather(day),
            "weather_runs": [{
                "id": "run", "available_at": at_hour(issue_day, 2).isoformat(), "hours": weather(self.day),
            }],
        }
        with TemporaryDirectory() as folder:
            path = Path(folder) / "snapshot.json"
            path.write_text(json.dumps(case))
            snapshot = load_snapshot(path)
        data = ForecastData((snapshot,))
        records = data.get(snapshot.release_id).features("m2", self.day.isoformat())["features"]
        self.assertEqual(records[0]["properties"]["expected_crashes"], 0)
        self.assertIsNone(records[1]["properties"]["expected_crashes"])
        self.assertEqual(records[1]["properties"]["reason"], "missing_length")


if __name__ == "__main__":
    unittest.main()
