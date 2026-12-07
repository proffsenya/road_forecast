import csv
import io
import json
import mimetypes
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from .catalog import DuplicateRelease
from .example import snapshot_example
from .models import MODEL_NAMES

WEB_ROOT = Path(__file__).resolve().parent.parent / "web" / "dist"
MAX_SNAPSHOT_BYTES = 8 * 1024 * 1024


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

        def do_POST(self):
            if urlsplit(self.path).path != "/api/releases":
                self.error(HTTPStatus.NOT_FOUND, "Метод API не найден.")
                return
            if data.imports_dir is None:
                self.error(HTTPStatus.METHOD_NOT_ALLOWED, "Импорт выпусков отключён.")
                return
            if self.headers.get_content_type() != "application/json":
                self.error(HTTPStatus.UNSUPPORTED_MEDIA_TYPE, "Загрузите файл JSON.")
                return
            try:
                size = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                size = 0
            if size > MAX_SNAPSHOT_BYTES:
                self.error(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, "Максимальный размер снимка — 8 МиБ.")
                return
            if size < 1:
                self.error(HTTPStatus.BAD_REQUEST, "Снимок пуст.")
                return
            payload = self.rfile.read(size)
            if len(payload) != size:
                self.error(HTTPStatus.BAD_REQUEST, "Загрузка снимка прервана.")
                return
            try:
                release = data.import_snapshot(payload)
            except DuplicateRelease:
                self.error(HTTPStatus.CONFLICT, "Такой выпуск уже есть. Откройте его в журнале или укажите новую редакцию.")
            except (UnicodeError, json.JSONDecodeError):
                self.error(HTTPStatus.BAD_REQUEST, "Файл должен содержать корректный JSON в кодировке UTF-8.")
            except KeyError as error:
                self.error(HTTPStatus.BAD_REQUEST, f"В снимке отсутствует обязательное поле {error.args[0]}.")
            except (ValueError, TypeError, OverflowError, RecursionError, RuntimeError) as error:
                self.error(HTTPStatus.BAD_REQUEST, f"Снимок не прошёл проверку. {error}")
            except OSError:
                self.error(HTTPStatus.INTERNAL_SERVER_ERROR, "Не удалось записать снимок на диск.")
            else:
                self.json({"release": release}, HTTPStatus.CREATED)

        def api(self, path, query):
            if path == "/api/health":
                self.json({"status": "ok"})
                return
            if path == "/api/releases":
                self.json({"releases": data.list_releases(), "import_enabled": data.imports_dir is not None})
                return
            if path == "/api/example-snapshot":
                payload = json.dumps(snapshot_example(), ensure_ascii=False, indent=2).encode("utf-8")
                self.send_payload(payload, filename="snapshot-example.json")
                return
            if path not in {"/api/forecast", "/api/evaluation", "/api/export"}:
                self.error(HTTPStatus.NOT_FOUND, "Метод API не найден.")
                return

            release = data.get(query.get("release", [None])[0])
            if release is None:
                self.error(HTTPStatus.NOT_FOUND, "Выпуск не найден.")
                return
            if path == "/api/evaluation":
                self.json(release.evaluation)
                return

            model = query.get("model", ["m2"])[0]
            day = query.get("date", [None])[0]
            if model not in MODEL_NAMES or (day is not None and day not in release.metadata["target_dates"]):
                self.error(HTTPStatus.BAD_REQUEST, "Модель или дата не входят в выбранный выпуск.")
                return
            collection = release.features(model, day)
            if path == "/api/forecast":
                self.json({"release": release.metadata, **collection})
                return

            format_ = query.get("format", ["geojson"])[0]
            stem = f'forecast-{release.metadata["issued_at"][:10]}-{model}'
            if release.metadata["revision"] > 1:
                stem += f'-r{release.metadata["revision"]}'
            if day:
                stem += f"-day-{day}"
            if format_ == "geojson":
                content = json.dumps(collection, ensure_ascii=False, allow_nan=False, indent=2).encode("utf-8")
                self.send_payload(content, media="application/geo+json", filename=f"{stem}.geojson")
            elif format_ == "csv":
                content = to_csv(collection["features"]).encode("utf-8-sig")
                self.send_payload(content, media="text/csv; charset=utf-8", filename=f"{stem}.csv")
            else:
                self.error(HTTPStatus.BAD_REQUEST, "Поддерживается GeoJSON или CSV.")

    return Handler
