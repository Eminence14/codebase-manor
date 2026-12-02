/**
 * Error construction for repo ingestion. Pure: no fetch, DOM, or React.
 */

import type { DemoRepoRef, IngestionError, IngestionErrorKind } from "./types";

export const DEMO_REPOS: DemoRepoRef[] = [
  {
    id: "manor",
    label: "Codebase Manor (this repo, with its Kiro specs)",
    owner: "Eminence14",
    repo: "codebase-manor",
  },
  {
    id: "express",
    label: "Express (lively and well kept)",
    owner: "expressjs",
    repo: "express",
  },
  {
    id: "atom",
    label: "Atom (abandoned in 2022)",
    owner: "atom",
    repo: "atom",
  },
];

export const MAX_ERROR_MESSAGE_LENGTH = 200;
const MAX_VALUE_LENGTH = 40;

export interface ErrorContext {
  /** Repository the failure relates to, e.g. "owner/repo". */
  repo?: string;
  /** Rate limit reset time as ISO 8601. Used only for `rate-limited`. */
  resetTime?: string;
  /** True when a personal access token is currently held. */
  hasToken?: boolean;
  /** Extra detail naming the cause (for example, what was wrong with the input). */
  detail?: string;
}

function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  if (max <= 3) return value.slice(0, max);
  return value.slice(0, max - 3) + "...";
}

function val(value: string | undefined, fallback: string): string {
  const v = (value ?? "").trim();
  return v.length > 0 ? truncate(v, MAX_VALUE_LENGTH) : fallback;
}

function buildMessage(kind: IngestionErrorKind, ctx: ErrorContext): string {
  const repo = val(ctx.repo, "that repository");
  switch (kind) {
    case "invalid-input": {
      const detail = ctx.detail ? ` (${truncate(ctx.detail.trim(), MAX_VALUE_LENGTH)})` : "";
      return `That is not a valid GitHub repository${detail}. Enter owner/repo or a github.com URL.`;
    }
    case "not-found":
      return `${repo} was not found. The repository may not exist or may be private.`;
    case "private-repo":
      return `${repo} is private or access was denied. Only public repositories can be read.`;
    case "rate-limited": {
      const reset = ctx.resetTime ? ` Try again after ${val(ctx.resetTime, "later")}.` : "";
      const hint = ctx.hasToken
        ? ""
        : " Entering a personal access token raises the limit.";
      return `GitHub rate limit reached.${reset}${hint}`;
    }
    case "timeout":
      return `GitHub did not respond in time for ${repo}. Check your connection and try again.`;
    case "too-large":
      return `${repo} has too many files to map. Try a smaller repository.`;
  }
}

export function makeIngestionError(
  kind: IngestionErrorKind,
  context: ErrorContext = {},
): IngestionError {
  const message = truncate(buildMessage(kind, context), MAX_ERROR_MESSAGE_LENGTH);
  const error: IngestionError = {
    kind,
    message,
    demoRepos: DEMO_REPOS.map((d) => ({ ...d })),
  };
  if (kind === "rate-limited" && context.resetTime !== undefined) {
    error.resetTime = context.resetTime;
  }
  return error;
}
