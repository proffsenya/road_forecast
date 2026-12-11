from dataclasses import replace
from datetime import timedelta
from functools import cache
from math import isfinite

from .domain import UNIT, at_hour
from .models import MODEL_NAMES, MODEL_VERSION, metrics, train
from .preparation import full_days

MIN_WEATHER_HOURS = 18
MAX_WEATHER_AGE = timedelta(hours=24)


def select_run(runs, cutoff):
    return max(
        (run for run in runs if run.available_at <= cutoff),
        key=lambda run: (run.available_at, run.id),
        default=None,
    )


def day_weather(run, segment, day, cutoff):
    empty = [], 0, None, None
    if run is None:
        return "partial", "weather_missing", *empty
    if cutoff - run.available_at > MAX_WEATHER_AGE:
        return "stale", "weather_stale", *empty

    hourly = [run.hours.get((segment.weather_cell, at_hour(day, hour))) for hour in range(24)]
    if any(item is not None and not item.valid() for item in hourly):
        return "invalid", "invalid_weather", *empty

    available = [item for item in hourly if item is not None]
    coverage = len(available)
    if coverage < MIN_WEATHER_HOURS:
        return "partial", "weather_missing", [], coverage, None, None

    conditions = [item.condition if item else "unknown" for item in hourly]
    if coverage < 24:
        return "partial", "weather_fallback", conditions, coverage, None, None
    temperature = round(sum(item.temperature for item in available) / 24, 1)
    precipitation = round(sum(item.precipitation for item in available), 1)
    return "ok", None, conditions, coverage, temperature, precipitation


def make_release(snapshot, fitted):
    run = select_run(snapshot.weather_runs, snapshot.released_at)
    release = {
        "id": snapshot.release_id,
        "revision": snapshot.revision,
        "issued_at": snapshot.released_at.isoformat(),
        "network_version": snapshot.network_version,
        "dataset": snapshot.dataset,
        "mode": snapshot.mode,
        "place": snapshot.place,
        "weather_run": run.id if run else None,
        "weather_available_at": run.available_at.isoformat() if run else None,
        "history_from": snapshot.history_from.isoformat(),
        "history_through": snapshot.history_through.isoformat(),
        "models": {model: {"label": label, "version": MODEL_VERSION} for model, label in MODEL_NAMES.items()},
        "unit": UNIT,
        "target_dates": [day.isoformat() for day in snapshot.target_dates],
        "segment_count": len(snapshot.segments),
    }
    records = {model: [] for model in MODEL_NAMES}
    for lead, day in enumerate(snapshot.target_dates, start=1):
        for segment in snapshot.segments:
            status, reason = segment.input_status()
            conditions, coverage, temperature, precipitation = [], 0, None, None
            if status == "ok":
                status, reason, conditions, coverage, temperature, precipitation = day_weather(
                    run, segment, day, snapshot.released_at
                )
            for model in MODEL_NAMES:
                value = None
                record_status, record_reason = status, reason
                if conditions:
                    value = fitted.total(model, segment, conditions)
                    if not isfinite(value) or value < 0:
                        value, record_status, record_reason = None, "invalid", "invalid_forecast"
                records[model].append({
                    "release_id": snapshot.release_id,
                    "issued_at": release["issued_at"],
                    "revision": snapshot.revision,
                    "network_version": snapshot.network_version,
                    "segment_id": segment.id,
                    "model": model,
                    "model_version": MODEL_VERSION,
                    "date": day.isoformat(),
                    "horizon": lead,
                    "expected_crashes": round(value, 8) if value is not None else None,
                    "unit": UNIT,
                    "status": record_status,
                    "reason": record_reason,
                    "weather_hours": coverage,
                    "temperature": temperature,
                    "precipitation": precipitation,
                })
    return release, records


def training_rows(snapshot, training_end, first_issue, lead, run_at):
    """Reuse each horizon's historical forecasts as they were available at issuance."""
    for row in snapshot.history:
        target = row.timestamp.date()
        if target > training_end or row.available_at > first_issue:
            continue
        issue = snapshot.issue_for_target(target, lead)
        run = run_at(issue)
        if run is None or issue - run.available_at > MAX_WEATHER_AGE:
            continue
        weather = run.hours.get((row.segment.weather_cell, row.timestamp))
        if weather is not None and weather.valid():
            yield replace(row, weather=weather)


def evaluate(snapshot):
    """Compare models on 21 target dates under the snapshot's release schedule."""
    last_target = snapshot.history_through
    first_target = last_target - timedelta(days=20)
    training_end = first_target - timedelta(days=9)
    first_issue = snapshot.issue_for_target(first_target, 7)
    run_at = cache(lambda cutoff: select_run(snapshot.weather_runs, cutoff))
    actual = full_days(row for row in snapshot.history if first_target <= row.timestamp.date() <= last_target)
    horizons = []
    for lead in (1, 7):
        training = list(training_rows(snapshot, training_end, first_issue, lead, run_at))
        fitted = train(training) if training else None
        observed, full_observed = [], []
        predicted = {model: [] for model in MODEL_NAMES}
        full_predicted = {model: [] for model in MODEL_NAMES}
        excluded, unknown_hours = 0, 0
        for (_, day), rows in actual.items():
            segment = rows[0].segment
            cutoff = snapshot.issue_for_target(day, lead)
            run = run_at(cutoff)
            _, _, conditions, coverage, _, _ = day_weather(run, segment, day, cutoff)
            if fitted is None or not conditions:
                excluded += 1
                continue
            events = sum(row.count for row in rows)
            observed.append(events)
            unknown_hours += 24 - coverage
            if coverage == 24:
                full_observed.append(events)
            for model in MODEL_NAMES:
                estimate = fitted.total(model, segment, conditions)
                predicted[model].append(estimate)
                if coverage == 24:
                    full_predicted[model].append(estimate)
        horizons.append({
            "lead": lead,
            "sample_size": len(observed),
            "full_weather_size": len(full_observed),
            "excluded": excluded,
            "unknown_hours": unknown_hours,
            "training_hours": len(training),
            "metrics": {model: metrics(observed, values) for model, values in predicted.items()} if observed else {},
            "full_weather_metrics": {
                model: metrics(full_observed, values) for model, values in full_predicted.items()
            } if full_observed else {},
        })
    return {
        "available": any(item["sample_size"] for item in horizons),
        "first_target": first_target.isoformat(),
        "last_target": last_target.isoformat(),
        "training_end": training_end.isoformat(),
        "horizons": horizons,
    }
