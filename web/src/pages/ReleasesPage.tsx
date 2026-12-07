import { Icon } from "../components/Icon";
import { ImportSnapshot } from "../components/ImportSnapshot";
import { clock, releaseModes, shortDate, wholeDate } from "../format";
import type { Release } from "../types";

export function ReleasesPage({ releases, active, onRelease, onImported }: {
  releases: Release[];
  active?: string;
  onImported?: (release: Release) => void;
  onRelease: (value: string) => void;
}) {
  return (
    <section>
      <div className="heading">
        <div>
          <p className="context"><Icon name="stack" /> Срезы данных</p>
          <h1>Выпуски прогноза</h1>
          <p className="intro">Даты расчёта, версии сети и источники каждого выпуска.</p>
        </div>
        {onImported && <ImportSnapshot onImported={onImported} />}
      </div>
      <div className="card eval-card release-list">
        <div className="card-heading"><div><h2>Журнал расчётов</h2><p>Время выпуска указано по Москве</p></div></div>
        {releases.length === 0 ? <p className="empty">В журнале пока нет выпусков.</p> : <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Выпуск</th>
                <th scope="col">Целевые даты</th>
                <th scope="col">Версия сети</th>
                <th scope="col">Метеовыпуск</th>
                <th scope="col">История до</th>
                <th scope="col"><span className="sr-only">Открыть</span></th>
              </tr>
            </thead>
            <tbody>
              {releases.map((item) => (
                <tr key={item.id}>
                  <th scope="row">
                    {wholeDate(item.issued_at)} · {clock(item.issued_at)}
                    <small>{item.id}{active === item.id && " · выбран"}</small>
                    <small>{releaseModes[item.mode]}</small>
                  </th>
                  <td>{shortDate(item.target_dates[0])} – {shortDate(item.target_dates[item.target_dates.length - 1])}</td>
                  <td>{item.network_version}<small>{item.dataset}</small></td>
                  <td>{item.weather_run || "—"}{item.weather_available_at && <small>{clock(item.weather_available_at)} МСК</small>}</td>
                  <td>{shortDate(item.history_through)}</td>
                  <td><button className="button button-quiet" onClick={() => onRelease(item.id)}>К карте <Icon name="arrow" /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>}
      </div>
    </section>
  );
}
