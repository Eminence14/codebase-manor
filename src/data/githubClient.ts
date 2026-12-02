/**
 * Low-level fetch wrapper for GitHub API_Host and Raw_Host calls.
 * Applies a timeout, attaches auth only for the API host, and maps failures
 * to IngestionError. Never throws, never logs, never echoes the token.
 */

import { makeIngestionError } from "../core/errors";
import type { IngestionError } from "../core/types";

export const API_BASE_URL = "https://api.github.com";
export const REQUEST_TIMEOUT_MS = 10000;

export interface GithubClientOptions {
  token?: string;
  timeoutMs: number;
  signal?: AbortSignal;
}

function repoFromPath(path: string): string | undefined {
  const m = /^\/?repos\/([^/?#]+)\/([^/?#]+)/.exec(path);
  return m ? `${m[1]}/${m[2]}` : undefined;
}

function resetToIso(value: string | null): string | undefined {
  if (value === null) return undefined;
  const secs = Number(value.trim());
  if (!Number.isFinite(secs) || value.trim() === "") return undefined;
  const d = new Date(secs * 1000);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

/**
 * Fetch with a timeout. Resolves to a Response, or "timeout" / "failed".
 */
async function timedFetch(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  external?: AbortSignal,
): Promise<Response | "timeout" | "failed"> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onExternalAbort = () => controller.abort();
  if (external) {
    if (external.aborted) controller.abort();
    else external.addEventListener("abort", onExternalAbort, { once: true });
  }
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch {
    return timedOut ? "timeout" : "failed";
  } finally {
    clearTimeout(timer);
    external?.removeEventListener("abort", onExternalAbort);
  }
}

export async function githubApiRequest(
  path: string,
  opts: GithubClientOptions,
): Promise<Response | IngestionError> {
  const hasToken = typeof opts.token === "string" && opts.token.length > 0;
  const repo = repoFromPath(path);
  try {
    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
    };
    if (hasToken) headers.Authorization = `Bearer ${opts.token}`;

    const url = `${API_BASE_URL}${path.startsWith("/") ? "" : "/"}${path}`;
    const result = await timedFetch(url, { headers }, opts.timeoutMs, opts.signal);

    if (result === "timeout") return makeIngestionError("timeout", { repo });
    if (result === "failed") return makeIngestionError("not-found", { repo });

    const res = result;
    if (res.ok) return res;

    const status = res.status;
    const exhausted = res.headers.get("x-ratelimit-remaining")?.trim() === "0";
    if (status === 429 || (status === 403 && exhausted)) {
      return makeIngestionError("rate-limited", {
        repo,
        resetTime: resetToIso(res.headers.get("x-ratelimit-reset")),
        hasToken,
      });
    }
    if (status === 401 || status === 403) return makeIngestionError("private-repo", { repo });
    return makeIngestionError("not-found", { repo });
  } catch {
    return makeIngestionError("not-found", { repo });
  }
}

export async function rawHostRequest(
  url: string,
  opts: { timeoutMs: number },
): Promise<Response | IngestionError> {
  try {
    // No Authorization header, ever, on the raw host.
    const result = await timedFetch(url, {}, opts.timeoutMs);
    if (result === "timeout") return makeIngestionError("timeout");
    if (result === "failed") return makeIngestionError("not-found");
    return result;
  } catch {
    return makeIngestionError("not-found");
  }
}
