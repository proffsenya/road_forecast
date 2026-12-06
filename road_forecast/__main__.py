import argparse
from http.server import ThreadingHTTPServer

from .demo import demo_snapshots
from .http import ForecastData, create_handler
from .inputs import load_snapshot


def main():
    parser = argparse.ArgumentParser(description="Семисуточный прогноз аварийности")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--snapshot", help="Путь к подготовленному входному снимку JSON")
    args = parser.parse_args()
    try:
        snapshots = (load_snapshot(args.snapshot),) if args.snapshot else tuple(demo_snapshots())
        handler = create_handler(ForecastData(snapshots))
    except (OSError, ValueError, KeyError, TypeError, RuntimeError) as error:
        parser.exit(1, f"Ошибка подготовки выпуска: {error}\n")

    with ThreadingHTTPServer(("127.0.0.1", args.port), handler) as server:
        print(f"Дорожный прогноз · http://127.0.0.1:{server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
