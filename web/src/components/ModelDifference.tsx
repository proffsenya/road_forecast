import { number } from "../format";
import type { Coverage, Horizon } from "../types";

export function horizonMetrics(horizon: Horizon, coverage: Coverage) {
  return coverage === "full" ? horizon.full_weather_metrics : horizon.metrics;
}

function relativeDeviance(horizon: Horizon, coverage: Coverage) {
  const { m1, m2 } = horizonMetrics(horizon, coverage);
  if (!m1 || !m2 || m1.deviance <= 0) return null;
  const difference = 100 * (m2.deviance - m1.deviance) / m1.deviance;
  return Number.isFinite(difference) ? difference : null;
}

function scaleLimit(values: (number | null)[]) {
  const max = Math.max(.1, ...values.map((value) => Math.abs(value ?? 0)));
  const magnitude = 10 ** Math.floor(Math.log10(max));
  return ([1, 2, 5, 10].find((step) => step * magnitude >= max) ?? 10) * magnitude;
}

function percentage(value: number, digits: number) {
  const sign = value < 0 ? "−" : value > 0 ? "+" : "";
  return `${sign}${number(Math.abs(value), digits)}%`;
}

export function ModelDifference({ horizons, coverage }: { horizons: Horizon[]; coverage: Coverage }) {
  const changes = horizons.map((horizon) => ({ lead: horizon.lead, delta: relativeDeviance(horizon, coverage) }));
  const limit = scaleLimit(changes.map(({ delta }) => delta));
  const precision = limit < 1 ? 1 : 0;

  return (
    <figure className="difference" aria-labelledby="difference-title">
      <figcaption>
        <h2 id="difference-title">Как M2 меняет ошибку</h2>
        <p>Изменение пуассоновской девиансы относительно M1</p>
      </figcaption>
      <div className="difference-chart">
        <div className="difference-axis" aria-hidden="true">
          <span>Ошибка ниже</span><span>0%</span><span>Ошибка выше</span>
        </div>
        {changes.map(({ lead, delta }) => {
          const direction = delta === null ? "" : delta < 0 ? "better" : delta > 0 ? "worse" : "equal";
          const display = delta === null ? "—" : percentage(delta, delta !== 0 && Math.abs(delta) < .01 ? 3 : 2);
          return (
            <div className="difference-row" key={lead}>
              <span className="difference-horizon">{lead === 1 ? "1 сутки" : `${lead} суток`}</span>
              <span className="difference-track" aria-hidden="true">
                {delta !== null && <span className={`difference-bar ${direction}`} style={{ width: `${Math.min(50, Math.abs(delta) / limit * 50)}%` }} />}
              </span>
              <strong
                className={`difference-value ${direction}`}
                aria-label={delta === null ? "Нет сопоставимых оценок для расчёта изменения" : undefined}
              >
                {display}
              </strong>
            </div>
          );
        })}
        <div className="difference-ticks" aria-hidden="true">
          <span>{percentage(-limit, precision)}</span><span>{percentage(limit, precision)}</span>
        </div>
      </div>
    </figure>
  );
}
