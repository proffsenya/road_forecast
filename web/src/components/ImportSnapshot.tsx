import { useRef, useState } from "react";
import type { FormEvent } from "react";

import { importSnapshot } from "../api";
import type { Release } from "../types";
import { Icon } from "./Icon";

const maxBytes = 8 * 1024 * 1024;

export function ImportSnapshot({ onImported }: { onImported: (release: Release) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const [file, setFile] = useState<File>();
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);

  function open() {
    form.current?.reset();
    setFile(undefined);
    setMessage("");
    dialog.current?.showModal();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || pending) return;
    if (file.size < 1 || file.size > maxBytes) {
      setMessage(file.size === 0 ? "Файл пуст." : "Размер файла превышает 8 МиБ.");
      return;
    }
    setPending(true);
    setMessage("");
    try {
      const release = await importSnapshot(file);
      dialog.current?.close();
      onImported(release);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Не удалось добавить выпуск.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <button className="button button-primary" onClick={open}>
        <Icon name="plus" />Добавить выпуск
      </button>
      <dialog ref={dialog} className="import-dialog" aria-labelledby="import-heading" onCancel={(event) => {
        if (pending) event.preventDefault();
      }}>
        <form ref={form} onSubmit={submit}>
          <div className="dialog-heading">
            <h2 id="import-heading">Добавить выпуск</h2>
            <p>Загрузи снимок с дорожной сетью, историей ДТП и метеопрогнозом. Модели рассчитают прогноз на семь суток.</p>
          </div>
          <div className="dialog-body">
            <label className="file-label" htmlFor="snapshot-file">Файл JSON</label>
            <input
              id="snapshot-file" type="file" accept=".json,application/json" aria-describedby="snapshot-help"
              required disabled={pending}
              onChange={(event) => { setFile(event.currentTarget.files?.[0]); setMessage(""); }}
            />
            <p className="dialog-help" id="snapshot-help">
              До 8 МиБ. <a href="/api/example-snapshot" download>Скачать синтетический пример</a>
            </p>
            {pending && <p className="dialog-help" role="status">Проверка данных и расчёт прогноза…</p>}
            {message && <p className="dialog-error" role="alert">{message}</p>}
          </div>
          <div className="dialog-actions">
            <button className="button" type="button" disabled={pending} onClick={() => dialog.current?.close()}>Отмена</button>
            <button className="button button-primary" disabled={!file || pending}>Рассчитать прогноз</button>
          </div>
        </form>
      </dialog>
    </>
  );
}
