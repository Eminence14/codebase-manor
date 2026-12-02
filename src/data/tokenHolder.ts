/**
 * Token_Holder: in-memory storage for an optional GitHub token.
 *
 * The token lives only in this module-scoped variable, so a page reload
 * clears it. It is never persisted to any browser storage mechanism.
 */
let token: string | undefined;

/** Store the token in memory. An empty string is treated as no token. */
export function setToken(value: string): void {
  token = value === "" ? undefined : value;
}

/** Discard the held token. */
export function clearToken(): void {
  token = undefined;
}

/** Return the held token, or undefined when none is set. */
export function getToken(): string | undefined {
  return token;
}
