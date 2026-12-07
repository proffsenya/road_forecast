import csv
import io
import json
import mimetypes
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from .models import MODEL_NAMES, train
from .service import evaluate, make_release

WEB_ROOT = Path(__file__).resolve().parent.parent / "web" / "dist"


class ForecastData:
    def __init__(self, snapshots):
        self.releases = {}
        self.records = {}
        self.segments = {}
        self.evaluations = {}
        snapshots_by_id = {}
        for snapshot in snapshots:
            if snapshot.release_id in self.releases:
                raise ValueError(f"duplicate release ID: {snapshot.release_id}")
            release, records = make_release(snapshot, train(snapshot.history))
            key = release["id"]
            self.releases[key] = release
            self.records[key] = records
            self.segments[key] = {item.id: item for item in snapshot.segments}
            snapshots_by_id[key] = snapshot
        self.ordered = sorted(
            self.releases, key=lambda key: (self.releases[key]["issued_at"], self.releases[key]["revision"]),
            reverse=True,
        )
        self.evaluations = {key: evaluate(snapshots_by_id[key]) for key in self.ordered}

    def features(self, key, model, day=None):
        features = []
        segments = self.segments[key]
        for record in self.records[key][model]:
            if day and record["date"] != day:
                continue
            segment = segments[record["segment_id"]]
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


def to_csv(features):
    if not features:
        return ""
    output = io.StringIO(newline="")
    fields = list(features[0]["properties"])
    writer = csv.DictWriter(output, fieldnames=fields)
    writer.writeheader()
    for feature in features:
        properties = feature["properties"]
        writer.writerow({
            key: "'" + value if isinstance(value, str) and value.lstrip().startswith(("=", "+", "-", "@")) else value
            for key, value in properties.items()
        })
    return output.getvalue()


def create_handler(data, web_root=WEB_ROOT):
    class Handler(BaseHTTPRequestHandler):
        def send_payload(self, payload, status=HTTPStatus.OK, media="application/json; charset=utf-8", filename=None):
            self.send_response(status)
            self.send_header("Content-Type", media)
            self.send_header("Content-Length", str(len(payload)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            if filename:
                self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
            self.end_headers()
            self.wfile.write(payload)

        def json(self, value, status=HTTPStatus.OK):
            self.send_payload(json.dumps(value, ensure_ascii=False, allow_nan=False).encode("utf-8"), status)

        def error(self, status, message):
            self.json({"error": message}, status)

        def do_GET(self):
            address = urlsplit(self.path)
            if address.path.startswith("/api/"):
                self.api(address.path, parse_qs(address.query))
                return
            relative = "index.html" if address.path == "/" else address.path.lstrip("/")
            target = (web_root / relative).resolve()
            if relative == "index.html" and not target.is_file():
                self.error(HTTPStatus.SERVICE_UNAVAILABLE, "Соберите интерфейс командой npm --prefix web run build.")
                return
            if not target.is_relative_to(web_root) or not target.is_file():
                self.error(HTTPStatus.NOT_FOUND, "Страница не найдена.")
                return
            media = mimetypes.guess_type(target)[0] or "application/octet-stream"
            self.send_payload(target.read_bytes(), media=media)

        def api(self, path, query):
            if path == "/api/health":
                self.json({"status": "ok"})
                return
            if path == "/api/releases":
                self.json({"releases": [data.releases[key] for key in data.ordered]})
                return
            if path not in {"/api/forecast", "/api/evaluation", "/api/export"}:
                self.error(HTTPStatus.NOT_FOUND, "Метод API не найден.")
                return

            key = query.get("release", [data.ordered[0]])[0]
            if key not in data.releases:
                self.error(HTTPStatus.NOT_FOUND, "Выпуск не найден.")
                return
            if path == "/api/evaluation":
                self.json(data.evaluations[key])
                return

            model = query.get("model", ["m2"])[0]
            day = query.get("date", [None])[0]
            if model not in MODEL_NAMES or (day is not None and day not in data.releases[key]["target_dates"]):
                self.error(HTTPStatus.BAD_REQUEST, "Модель или дата не входят в выбранный выпуск.")
                return
            collection = data.features(key, model, day)
            if path == "/api/forecast":
                self.json({"release": data.releases[key], **collection})
                return

            format_ = query.get("format", ["geojson"])[0]
            stem = f'forecast-{data.releases[key]["issued_at"][:10]}-{model}'
            if format_ == "geojson":
                content = json.dumps(collection, ensure_ascii=False, allow_nan=False, indent=2).encode("utf-8")
                self.send_payload(content, media="application/geo+json", filename=f"{stem}.geojson")
            elif format_ == "csv":
                content = to_csv(collection["features"]).encode("utf-8-sig")
                self.send_payload(content, media="text/csv; charset=utf-8", filename=f"{stem}.csv")
            else:
                self.error(HTTPStatus.BAD_REQUEST, "Поддерживается GeoJSON или CSV.")

    return Handler
