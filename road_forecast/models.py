from dataclasses import dataclass

import numpy as np
from scipy.optimize import minimize
from scipy.special import xlogy

GROUPS = ("arterial", "collector", "local")
WEATHER_MULTIPLIER = {"clear": 1, "rain": 1.22, "fog": 1.27, "snow": 1.30}
PERIOD_MULTIPLIER = {"day": 1, "evening": 1.12, "night": 1.18}
MODEL_NAMES = {"m1": "Фиксированные поправки", "m2": "Пуассоновская регрессия"}
MODEL_VERSION = "1.0.0"


def period(hour):
    if 6 <= hour < 18:
        return "day"
    if 18 <= hour < 22:
        return "evening"
    return "night"


def fixed_weight(hour, weather):
    return WEATHER_MULTIPLIER.get(weather, 1) * PERIOD_MULTIPLIER[period(hour)]


def encode(road_class, hour, weather):
    return [
        *(road_class == group for group in GROUPS),
        *(weather == condition for condition in ("rain", "snow", "fog")),
        *(period(hour) == item for item in ("evening", "night")),
    ]


@dataclass(frozen=True)
class Models:
    fixed_rates: dict
    coefficients: np.ndarray | None

    def total(self, model, segment, conditions):
        if self.coefficients is None:
            return 0.0
        if model == "m1":
            exposure = sum(fixed_weight(hour, weather) for hour, weather in enumerate(conditions))
            return self.fixed_rates[segment.road_class] * segment.length_km * exposure
        matrix = np.asarray([encode(segment.road_class, hour, weather) for hour, weather in enumerate(conditions)])
        return float(segment.length_km * np.exp(matrix @ self.coefficients).sum())


def train(rows):
    if not rows:
        raise ValueError("no complete training observations")

    counts = np.asarray([row.count for row in rows], dtype=float)
    if counts.sum() == 0:
        return Models(dict.fromkeys(GROUPS, 0.0), None)

    exposure = np.asarray([row.segment.length_km for row in rows])
    matrix = np.asarray(
        [encode(row.segment.road_class, row.timestamp.hour, row.weather.condition) for row in rows],
        dtype=float,
    )
    weights = np.asarray([fixed_weight(row.timestamp.hour, row.weather.condition) for row in rows])
    group_counts = counts @ matrix[:, :3]
    group_exposure = (exposure * weights) @ matrix[:, :3]
    pooled = counts.sum() / (exposure * weights).sum()
    # Sparse groups borrow the pooled rate instead of treating unseen events as a zero rate.
    fixed_rates = dict(zip(GROUPS, (group_counts + 3) / (group_exposure + 3 / pooled)))
    start = np.array([*(np.log([fixed_rates[group] for group in GROUPS])), 0, 0, 0, 0, 0])
    penalty = np.array([3, 3, 3, 2, 2, 2, 0.5, 0.5])
    prior = np.array([np.log(pooled)] * 3 + [0.0] * 5)
    offset = np.log(exposure)

    def loss(coefficients):
        linear = offset + matrix @ coefficients
        mean = np.exp(linear)
        distance = coefficients - prior
        value = np.sum(mean - counts * linear) + 0.5 * np.dot(penalty, distance**2)
        return value, matrix.T @ (mean - counts) + penalty * distance

    result = minimize(loss, start, jac=True, bounds=[(-30, 1)] * 3 + [(-4, 4)] * 5, method="L-BFGS-B")
    if not result.success:
        raise RuntimeError(f"forecast model failed to converge: {result.message}")
    return Models({key: float(value) for key, value in fixed_rates.items()}, result.x)


def metrics(observed, predicted):
    y = np.asarray(observed, dtype=float)
    estimates = np.asarray(predicted, dtype=float)
    clipped = np.maximum(estimates, 1e-6)
    deviations = 2 * (xlogy(y, y / clipped) - y + clipped)
    return {
        "deviance": float(deviations.mean()),
        "mae": float(np.abs(estimates - y).mean()),
        "rmse": float(np.sqrt(np.square(estimates - y).mean())),
        "observed": int(y.sum()),
        "predicted": float(estimates.sum()),
        "clipped": int((estimates < 1e-6).sum()),
    }
