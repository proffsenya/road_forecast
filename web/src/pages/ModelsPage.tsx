import { apiPath, useApi } from "../api";
import { Icon } from "../components/Icon";
import { RequestNotice } from "../components/RequestNotice";
import { number, wholeDate } from "../format";
import type { Coverage, Evaluation, Horizon, Model, Release } from "../types";

const labels: Record<Model, string> = {
  m1: "M1 · Фиксированные поправки",
  m2: "M2 · Пуассоновская регрессия",
};

function HorizonCard({ horizon, coverage }: { horizon: Horizon; coverage: Coverage }) {
  const full = coverage === "full";
  const data = full ? horizon.full_weather_metrics : horizon.metrics;
  const count = full ? horizon.full_weather_size : horizon.sample_size;
  const minDeviance = Math.min(...Object.values(data).map((metrics) => metrics.deviance));

  return (
    <article className="card eval-card">
      <div className="card-heading">
        <div>
          <h2>{horizon.lead === 1 ? "Первые сутки" : "Седьмые сутки"}</h2>
          <p>{count} наблюдений (участок × сутки){!full && ` · ${horizon.excluded} исключено`}</p>
        </div>
        <span className="tag">+{horizon.lead} сут.</span>
      </div>
      {count ? (
        <div className="table-scroll">
          <table className="table">
            <thead><tr><th scope="col">Модель</th><th scope="col">Девианса</th><th scope="col">MAE</th><th scope="col">RMSE</th></tr></thead>
            <tbody>
              {(["m1", "m2"] as const).map((model) => {
                const metrics = data[model];
                if (!metrics) return null;
                return (
                  <tr key={model}>
                    <th scope="row">{labels[model]}<small>{number(metrics.predicted, 2)} прогноз · {metrics.observed} факт</small></th>
                    <td className={metrics.deviance === minDeviance ? "model-best" : undefined}>{number(metrics.deviance, 3)}</td>
                    <td>{number(metrics.mae, 3)}</td>
                    <td>{number(metrics.rmse, 3)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : <p className="empty">Нет общих наблюдений для этого горизонта.</p>}
    </article>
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
    <>
      <div className="card">
        <div className="card-heading">
          <div><h2>Проверочный период</h2><p>{wholeDate(evaluation.first_target)} — {wholeDate(evaluation.last_target)}</p></div>
          <span className="tag">{release.mode === "local" ? "Локальная выборка" : "Синтетическая выборка"}</span>
        </div>
        <p className="method-note">Обучение до {wholeDate(evaluation.training_end)} включительно. Меньшая пуассоновская девианса выделена цветом.</p>
      </div>
      <div className="ranking-controls evaluation-group" role="group" aria-label="Выборка для сравнения">
        <button aria-pressed={coverage === "common"} onClick={() => onCoverage("common")}>Общая выборка</button>
        <button aria-pressed={coverage === "full"} onClick={() => onCoverage("full")}>Полные метеоданные</button>
      </div>
      <div className="evaluation-grid">
        {evaluation.horizons.map((item) => <HorizonCard key={item.lead} horizon={item} coverage={coverage} />)}
      </div>
      {release.mode !== "local" && <p className="method-note">Показатели рассчитаны на синтетических ДТП и метеопрогнозах.</p>}
    </>
  );
}

export function ModelsPage({ release, coverage, onCoverage }: {
  release: Release;
  coverage: Coverage;
  onCoverage: (value: Coverage) => void;
}) {
  const request = useApi<Evaluation>(apiPath("evaluation", { release: release.id }));

  return (
    <section>
      <div className="heading">
        <div>
          <p className="context"><Icon name="chart" /> Проверка прогноза</p>
          <h1>Сравнение моделей</h1>
          <p className="intro">Ошибки двух моделей на одних и тех же отложенных датах.</p>
        </div>
        <a className="button" href="#map"><Icon name="map" />К карте</a>
      </div>
      {request.status === "loading" && <RequestNotice />}
      {request.status === "error" && <RequestNotice message={request.message} onRetry={request.retry} />}
      {request.status === "ready" && (
        <ModelScores evaluation={request.data} release={release} coverage={coverage} onCoverage={onCoverage} />
      )}
    </section>
  );
}
