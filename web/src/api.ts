import { useEffect, useState } from "react";

import type { Release } from "./types";

type Resource<T> =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: T };

export function apiPath(route: string, params: Record<string, string>) {
  return `/api/${route}?${new URLSearchParams(params)}`;
}

export function useApi<T>(path: string) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ path: string; attempt: number; resource: Resource<T> }>();
  const current: Resource<T> = result?.path === path && result.attempt === attempt
    ? result.resource
    : { status: "loading" };

  useEffect(() => {
    const request = new AbortController();

    async function load() {
      try {
        const response = await fetch(path, { signal: request.signal });
        if (!response.ok) {
          const problem: { error?: string } = await response.json().catch(() => ({}));
          throw new Error(problem.error || "Сервис расчёта недоступен.");
        }
        const data: T = await response.json();
        if (!request.signal.aborted) setResult({ path, attempt, resource: { status: "ready", data } });
      } catch (error) {
        if (request.signal.aborted) return;
        const message = error instanceof Error ? error.message : "Не удалось загрузить прогноз.";
        setResult({ path, attempt, resource: { status: "error", message } });
      }
    }

    void load();
    return () => request.abort();
  }, [path, attempt]);

  return { ...current, retry: () => setAttempt((value) => value + 1) };
}

export async function importSnapshot(file: File): Promise<Release> {
  const response = await fetch("/api/releases", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: file,
  });
  if (!response.ok) {
    const problem: { error?: string } = await response.json().catch(() => ({}));
    throw new Error(problem.error || "Не удалось добавить выпуск.");
  }
  const result: { release: Release } = await response.json();
  return result.release;
}
