/**
 * Input_Parser: turns user text into a RepoRef or an invalid-input error.
 * Pure: no fetch, DOM, or React. Never throws.
 */

import { makeIngestionError } from "./errors";
import type { IngestionError, RepoRef } from "./types";

const ALLOWED_HOSTS = new Set(["github.com", "www.github.com"]);
const NAME_PATTERN = /^[A-Za-z0-9_.-]+$/;
const HOST_LIKE_PATTERN = /\.[A-Za-z]{2,}$/;
const DOT_SEGMENT = /^\.\.?$/;

function invalid(detail: string): IngestionError {
  return makeIngestionError("invalid-input", { detail });
}

function nonEmptySegments(path: string): string[] {
  return path.split("/").filter((s) => s.length > 0);
}

function stripQueryAndFragment(text: string): string {
  const cut = text.search(/[?#]/);
  return cut === -1 ? text : text.slice(0, cut);
}

function buildRef(segments: string[]): RepoRef | IngestionError {
  if (segments.length < 2) return invalid("expected owner/repo");
  const owner = segments[0];
  let repo = segments[1];
  if (repo.toLowerCase().endsWith(".git")) repo = repo.slice(0, -4);
  if (!NAME_PATTERN.test(owner) || !NAME_PATTERN.test(repo)) {
    return invalid("owner or repo has invalid characters");
  }
  // "." and ".." are path segments, not names: as an owner or repo they would make
  // the API request URL resolve outside /repos/{owner}/{repo}.
  if (DOT_SEGMENT.test(owner) || DOT_SEGMENT.test(repo)) {
    return invalid("owner or repo cannot be . or ..");
  }
  return { owner, repo };
}

function looksLikeUrl(text: string): boolean {
  if (text.includes("://")) return true;
  const first = text.split(/[/?#]/, 1)[0].toLowerCase();
  return ALLOWED_HOSTS.has(first);
}

function parseUrl(text: string): RepoRef | IngestionError {
  const withScheme = text.includes("://") ? text : `https://${text}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return invalid("could not read URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return invalid("URL must use http or https");
  }
  if (!ALLOWED_HOSTS.has(url.hostname.toLowerCase()) || url.port !== "") {
    return invalid("host must be github.com");
  }
  return buildRef(nonEmptySegments(url.pathname));
}

function parseBare(text: string): RepoRef | IngestionError {
  const segments = nonEmptySegments(stripQueryAndFragment(text));
  // "evilgithub.com/a/b" must not be read as owner "evilgithub.com".
  if (segments.length > 2 && HOST_LIKE_PATTERN.test(segments[0])) {
    return invalid("host must be github.com");
  }
  return buildRef(segments);
}

export function parseRepoInput(input: string): RepoRef | IngestionError {
  try {
    if (typeof input !== "string") return invalid("input must be text");
    const text = input.trim();
    if (text.length === 0) return invalid("input is empty");
    return looksLikeUrl(text) ? parseUrl(text) : parseBare(text);
  } catch {
    return invalid("could not read input");
  }
}

export function formatRepoRef(ref: RepoRef): string {
  return `${ref.owner}/${ref.repo}`;
}
