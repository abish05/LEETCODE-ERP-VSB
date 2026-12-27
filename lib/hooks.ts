"use client";

import useSWR, { type SWRConfiguration } from "swr";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function formatApiErrorMessage(base: string, details: unknown): string {
  if (
    details &&
    typeof details === "object" &&
    "fieldErrors" in details &&
    details.fieldErrors &&
    typeof details.fieldErrors === "object"
  ) {
    const summary = Object.entries(details.fieldErrors as Record<string, unknown>)
      .map(([field, msgs]) => {
        if (!Array.isArray(msgs) || msgs.length === 0) return "";
        return `${field}: ${msgs.join(", ")}`;
      })
      .filter(Boolean)
      .join(" · ");
    if (summary && !base.includes(summary)) {
      return `${base} — ${summary}`;
    }
  }
  return base;
}

export async function fetcher<T>(url: string): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin" });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    let details: unknown;
    try {
      const body = await response.json();
      details = body.details;
      message = formatApiErrorMessage(body.error ?? message, details);
    } catch {
      /* Non-JSON error body — keep the status-based message. */
    }
    throw new ApiError(message, response.status, details);
  }

  return response.json() as Promise<T>;
}

/** POST/PATCH/DELETE helper with the same error shape as `fetcher`. */
export async function mutateJson<T>(
  url: string,
  method: "POST" | "PATCH" | "PUT" | "DELETE",
  body?: unknown,
): Promise<T> {
  const response = await fetch(url, {
    method,
    credentials: "same-origin",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    let details: unknown;
    try {
      const payload = await response.json();
      details = payload.details;
      message = formatApiErrorMessage(payload.error ?? message, details);
    } catch {
      /* ignore */
    }
    throw new ApiError(message, response.status, details);
  }

  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

const defaults: SWRConfiguration = {
  revalidateOnFocus: false,
  keepPreviousData: true,
  shouldRetryOnError: false,
};

export function useApi<T>(key: string | null, config?: SWRConfiguration) {
  return useSWR<T, ApiError>(key, fetcher<T>, { ...defaults, ...config });
}
