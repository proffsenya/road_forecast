import { useEffect, useState, useSyncExternalStore } from "react";

import { useApi } from "./api";
import { Icon } from "./components/Icon";
import { releaseModes } from "./format";
import { RequestNotice } from "./components/RequestNotice";
import { ForecastPage } from "./pages/ForecastPage";
import { ModelsPage } from "./pages/ModelsPage";
import { ReleasesPage } from "./pages/ReleasesPage";
import type { Coverage, Model, Release, ReleaseCatalog, ReleaseMode } from "./types";

const sections = [
  { page: "map", icon: "map", label: "Карта прогноза" },
  { page: "models", icon: "chart", label: "Сравнение моделей" },
  { page: "releases", icon: "stack", label: "Выпуски" },
] as const;

type Page = typeof sections[number]["page"];

function subscribeToHash(change: () => void) {
  window.addEventListener("hashchange", change);
  return () => window.removeEventListener("hashchange", change);
}

function currentPage(): Page {
  const hash = window.location.hash.slice(1);
  return sections.find(({ page }) => page === hash)?.page ?? "map";
}

function Header({ page, mode }: { page: Page; mode?: ReleaseMode }) {
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <a className="brand" href="#map" aria-label="ИГИС БДД, карта прогноза">
          <Icon name="brand" className="brand-mark" />
          <span><b>ИГИС БДД</b><small>Дорожная безопасность</small></span>
        </a>
        <nav className="navigation" aria-label="Разделы">
          {sections.map((item) => (
            <a href={`#${item.page}`} key={item.page} aria-current={page === item.page ? "page" : undefined}>
              <Icon name={item.icon} />{item.label}
            </a>
          ))}
        </nav>
        {mode && <span className="mode"><span className="mode-dot" />{releaseModes[mode]}</span>}
      </div>
    </header>
  );
}

export function App() {
  const page = useSyncExternalStore(subscribeToHash, currentPage);
  const [releaseId, setReleaseId] = useState<string>();
  const [imported, setImported] = useState<Release[]>([]);
  const [model, setModel] = useState<Model>("m2");
  const [coverage, setCoverage] = useState<Coverage>("common");

  const request = useApi<ReleaseCatalog>("/api/releases");
  const serverReleases = request.status === "ready" ? request.data.releases : [];
  const releases = [...serverReleases, ...imported].sort(
    (one, two) => Date.parse(two.issued_at) - Date.parse(one.issued_at) || two.revision - one.revision,
  );
  const importEnabled = request.status === "ready" && request.data.import_enabled;
  const release = releases.find((item) => item.id === releaseId) ?? releases[0];

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [page]);

  function openRelease(id: string) {
    setReleaseId(id);
    window.location.hash = "map";
  }

  function openImported(item: Release) {
    setImported((previous) => [...previous, item]);
    openRelease(item.id);
  }

  return (
    <>
      <Header page={page} mode={release?.mode} />
      <main className="workspace">
        {request.status === "loading" && <RequestNotice />}
        {request.status === "error" && <RequestNotice message={request.message} onRetry={request.retry} />}
        {request.status === "ready" && !release && page !== "releases" && <RequestNotice message="В сервисе ещё нет выпусков." onRetry={request.retry} />}
        {release && <>
          <ForecastPage
            hidden={page !== "map"} release={release} releases={releases}
            model={model} onModel={setModel} onRelease={setReleaseId}
          />
          {page === "models" && <ModelsPage release={release} coverage={coverage} onCoverage={setCoverage} />}
        </>}
        {page === "releases" && request.status === "ready" && (
          <ReleasesPage
            releases={releases} active={release?.id} onRelease={openRelease}
            onImported={importEnabled ? openImported : undefined}
          />
        )}
      </main>
    </>
  );
}
