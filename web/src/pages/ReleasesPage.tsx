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
          <h1>Выпуски прогноза</h1>
          <p className="intro">Время выпуска указано по Москве</p>
        </div>
        {onImported && <ImportSnapshot onImported={onImported} />}
      </div>
      <div className="data-sheet release-list">
        {releases.length === 0 ? <p className="empty">В журнале пока нет выпусков.</p> : (
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Журнал выпусков">
          <table className="table journal-table">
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
                <tr key={item.id} className={active === item.id ? "current-release" : undefined}>
                  <th scope="row">
                    <span className="journal-time">{wholeDate(item.issued_at)} · {clock(item.issued_at)}</span>
                    <small>{item.id}</small>
                    <small>{releaseModes[item.mode]}{active === item.id && " · открыт"}</small>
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
          </div>
        )}
      </div>
    </section>
  );
}
