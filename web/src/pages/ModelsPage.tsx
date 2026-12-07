import { apiPath, useApi } from "../api";
import { ModelDifference, horizonMetrics } from "../components/ModelDifference";
import { RequestNotice } from "../components/RequestNotice";
import { number, shortDate, wholeDate } from "../format";
import type { Coverage, Evaluation, Horizon, Model, Release } from "../types";

const labels: Record<Model, string> = {
  m1: "Фиксированные поправки",
  m2: "Пуассоновская регрессия",
};

function HorizonRows({ horizon, coverage }: { horizon: Horizon; coverage: Coverage }) {
  const full = coverage === "full";
  const data = horizonMetrics(horizon, coverage);
  const count = full ? horizon.full_weather_size : horizon.sample_size;
  const minDeviance = Math.min(...Object.values(data).map((metrics) => metrics.deviance));

  return (
    <tbody>
      <tr className="horizon-row">
        <th colSpan={5} scope="rowgroup">
          <strong>{horizon.lead === 1 ? "Первые сутки" : "Седьмые сутки"}</strong>
          <span>{count} наблюдений{!full && ` · ${horizon.excluded} исключено`}</span>
        </th>
      </tr>
      {count ? (["m1", "m2"] as const).map((model) => {
        const metrics = data[model];
        if (!metrics) return null;
        return (
          <tr key={model}>
            <th scope="row"><span className="model-code">{model.toUpperCase()}</span><span className="model-label">{labels[model]}</span></th>
            <td className={metrics.deviance === minDeviance ? "model-best" : undefined}>{number(metrics.deviance, 4)}</td>
            <td>{number(metrics.mae, 3)}</td>
            <td>{number(metrics.rmse, 3)}</td>
            <td>{number(metrics.predicted, 2)} / {metrics.observed}</td>
          </tr>
        );
      }) : <tr><td colSpan={5}>Нет общих наблюдений для этого горизонта.</td></tr>}
    </tbody>
  );
}

function ModelScores({ evaluation, release, coverage, onCoverage }: {
  evaluation: Evaluation;
  release: Release;
  coverage: Coverage;
  onCoverage: (value: Coverage) => void;
}) {
  if (!evaluation.available) {
    return (
      <p className="notice">
        {release.mode === "example"
          ? "В примере достаточно данных для расчёта выпуска. Для оценки качества нужны более длинная история ДТП и архив метеопрогнозов."
          : "В этом выпуске недостаточно исторических данных и архивных метеопрогнозов для проверки на отложенных датах."}
      </p>
    );
  }

  return (
    <div className="comparison-sheet">
      <div className="comparison-controls">
        <p className="comparison-period">
          <span>Проверочный период</span>
          <strong>{shortDate(evaluation.first_target)} — {wholeDate(evaluation.last_target)}</strong>
        </p>
        <div className="evaluation-group" role="group" aria-label="Выборка для сравнения">
          <button aria-pressed={coverage === "common"} onClick={() => onCoverage("common")}>Общая выборка</button>
          <button aria-pressed={coverage === "full"} onClick={() => onCoverage("full")}>Полные метеоданные</button>
        </div>
      </div>
      <ModelDifference horizons={evaluation.horizons} coverage={coverage} />
      <section className="data-sheet model-results" aria-labelledby="model-results-heading">
        <div className="result-heading">
          <h2 id="model-results-heading">Метрики по горизонтам</h2>
          <p>Обучение до {wholeDate(evaluation.training_end)}</p>
        </div>
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Таблица ошибок по моделям и горизонтам">
          <table className="table comparison-table">
            <thead>
              <tr>
                <th scope="col">Модель</th>
                <th scope="col">Девианса</th>
                <th scope="col">MAE</th>
                <th scope="col">RMSE</th>
                <th scope="col">Прогноз / факт</th>
              </tr>
            </thead>
            {evaluation.horizons.map((horizon) => <HorizonRows key={horizon.lead} horizon={horizon} coverage={coverage} />)}
          </table>
        </div>
        <p className="method-note">Меньшая пуассоновская девианса выделена для каждого горизонта. Одно наблюдение — один участок за сутки.</p>
      </section>
    </div>
  );
}

export function ModelsPage({ release, coverage, onCoverage }: {
  release: Release;
  coverage: Coverage;
  onCoverage: (value: Coverage) => void;
}) {
  const request = useApi<Evaluation>(apiPath("evaluation", { release: release.id }));

  return (
    <section className="models-page">
      <div className="heading">
        <div>
          <h1>Сравнение моделей</h1>
          <p className="intro">{release.place} <span aria-hidden="true">/</span> Ошибки на отложенных датах</p>
        </div>
      </div>
      {request.status === "loading" && <RequestNotice />}
      {request.status === "error" && <RequestNotice message={request.message} onRetry={request.retry} />}
      {request.status === "ready" && (
        <ModelScores evaluation={request.data} release={release} coverage={coverage} onCoverage={onCoverage} />
      )}
    </section>
  );
}
