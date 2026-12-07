import csv
import io
import json
import unittest
from datetime import date, timedelta
from http import HTTPStatus
from pathlib import Path
from tempfile import TemporaryDirectory

from road_forecast.demo import demo_snapshots
from road_forecast.domain import Event, Weather, WeatherRun, at_hour
from road_forecast.http import ForecastData, create_handler
from road_forecast.inputs import load_snapshot
from road_forecast.models import fixed_weight, metrics
from road_forecast.preparation import nearest_segment, prepare_history
from road_forecast.service import day_weather, select_run


class BufferedConnection:
    def __init__(self, path):
        self.request = io.BytesIO(f"GET {path} HTTP/1.0\r\nHost: localhost\r\n\r\n".encode())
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
        cls.key = cls.data.ordered[0]
        cls.release = cls.data.releases[cls.key]
        cls.segment = cls.snapshots[-1].segments[0]
        cls.day = date.fromisoformat(cls.release["target_dates"][0])
        cls.issue = at_hour(cls.day - timedelta(days=1), 6)

    def request(self, path, **handler_options):
        connection = BufferedConnection(path)
        handler = create_handler(self.data, **handler_options)
        handler.log_message = lambda *_args: None
        handler(connection, ("127.0.0.1", 0), None)
        head, body = connection.response.getvalue().split(b"\r\n\r\n", 1)
        status = int(head.split(b" ", 2)[1])
        return status, head.decode(), body

    def test_release_contract_and_determinism(self):
        self.assertEqual(len(self.data.ordered), 3)
        records = self.data.features(self.key, "m2")["features"]
        self.assertEqual(len(records), 16 * 7)
        self.assertEqual(len({feature["id"] for feature in records}), len(records))
        for feature in records:
            props = feature["properties"]
            self.assertEqual(props["network_version"], self.release["network_version"])
            self.assertEqual(props["release_id"], self.key)
            self.assertEqual(props["issued_at"], self.release["issued_at"])
            self.assertIn(props["horizon"], range(1, 8))
            if props["expected_crashes"] is None:
                self.assertIsNotNone(props["reason"])
            else:
                self.assertGreaterEqual(props["expected_crashes"], 0)
        records_again = ForecastData((self.snapshots[-1],)).features(self.key, "m2")["features"]
        self.assertEqual(records_again, records)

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
        self.assertIn('filename="forecast-2026-12-07-m1.csv"', header)
        entries = list(csv.DictReader(io.StringIO(payload.decode("utf-8-sig"))))
        self.assertEqual([row["segment_id"] for row in entries], [item["properties"]["segment_id"] for item in records])
        self.assertEqual(self.request("/api/forecast?model=unknown")[0], HTTPStatus.BAD_REQUEST)
        self.assertEqual(self.request("/api/forecast?release=missing")[0], HTTPStatus.NOT_FOUND)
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
        evaluation = self.data.evaluations[self.key]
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
            "released_at": self.issue.isoformat(), "history_from": day.isoformat(), "history_through": day.isoformat(),
            "segments": [segment, {**segment, "id": "B", "length_km": None}],
            "events": [],
            "coverage": [{
                "segment_id": "A", "date": day.isoformat(),
                "available_at": at_hour(day + timedelta(days=1)).isoformat(),
            }],
            "history_weather": weather(day),
            "weather_runs": [{
                "id": "run", "available_at": self.issue.isoformat(), "hours": weather(self.day),
            }],
        }
        with TemporaryDirectory() as folder:
            path = Path(folder) / "snapshot.json"
            path.write_text(json.dumps(case))
            snapshot = load_snapshot(path)
        data = ForecastData((snapshot,))
        records = data.features(snapshot.release_id, "m2", self.day.isoformat())["features"]
        self.assertEqual(records[0]["properties"]["expected_crashes"], 0)
        self.assertIsNone(records[1]["properties"]["expected_crashes"])
        self.assertEqual(records[1]["properties"]["reason"], "missing_length")


if __name__ == "__main__":
    unittest.main()
