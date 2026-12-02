import { useState } from "react";
import type { FormEvent } from "react";
import { DEMO_REPOS } from "../core/errors";
import type { DemoRepoRef, IngestionError, IngestionErrorKind } from "../core/types";
import { setToken } from "../data/tokenHolder";

const WAX_RED = "#d2412f";

/** One distinct plain-word heading per Ingestion_Error kind (Requirement 16.10). */
export const ERROR_HEADINGS: Record<IngestionErrorKind, string> = {
  "invalid-input": "That doesn't look like a repository",
  "not-found": "Repository not found",
  "private-repo": "Repository is private",
  "rate-limited": "GitHub rate limit reached",
  timeout: "GitHub took too long",
  "too-large": "Repository is too large",
};

export interface LandingPageProps {
  /** Called with the raw input text on submit. */
  onSubmit: (text: string) => void;
  onDemo: (demo: DemoRepoRef) => void;
  error?: IngestionError | null;
  /** Input text to keep after an error (Requirement 16.7). */
  initialInput?: string;
  /** Demo buttons when there is no error. Defaults to the three Demo_Repos. */
  demoRepos?: DemoRepoRef[];
}

export function LandingPage({
  onSubmit,
  onDemo,
  error,
  initialInput = "",
  demoRepos = DEMO_REPOS,
}: LandingPageProps) {
  const [text, setText] = useState(initialInput);
  const [tokenText, setTokenText] = useState("");
  const [tokenSaved, setTokenSaved] = useState(false);

  const buttons = error ? error.demoRepos : demoRepos;

  function submit(e: FormEvent) {
    e.preventDefault();
    onSubmit(text);
  }

  function saveToken(e: FormEvent) {
    e.preventDefault();
    // Only the in-memory Token_Holder receives the token (Requirement 16.9).
    setToken(tokenText);
    setTokenText("");
    setTokenSaved(true);
  }

  return (
    <main className="landing-page">
      <h1 className="landing-title" style={{ fontFamily: "'IM Fell English', serif" }}>
        Codebase Manor
      </h1>

      <form className="landing-card paper-card" onSubmit={submit}>
        <label htmlFor="repo-input">Enter a repo to haunt</label>
        <input
          id="repo-input"
          type="text"
          value={text}
          placeholder="owner/repo or https://github.com/owner/repo"
          onChange={(e) => setText(e.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
        <button type="submit" className="submit-button">
          Haunt it
        </button>
      </form>

      {error && (
        <section className="landing-error paper-card" role="alert">
          <h2 style={{ color: WAX_RED }}>{ERROR_HEADINGS[error.kind]}</h2>
          <p className="error-message" style={{ color: WAX_RED }}>
            {error.message}
          </p>
          {error.kind === "rate-limited" && (
            <div className="rate-limit-help">
              {error.resetTime && (
                <p className="reset-time">
                  Limit resets at{" "}
                  <time dateTime={error.resetTime}>
                    {new Date(error.resetTime).toLocaleString()}
                  </time>
                  .
                </p>
              )}
              <form onSubmit={saveToken}>
                <label htmlFor="token-input">GitHub personal access token (optional)</label>
                <input
                  id="token-input"
                  type="password"
                  value={tokenText}
                  onChange={(e) => {
                    setTokenText(e.target.value);
                    setTokenSaved(false);
                  }}
                  autoComplete="off"
                />
                <button type="submit">Use token</button>
                {tokenSaved && <span className="token-saved"> Token held in memory only.</span>}
              </form>
            </div>
          )}
        </section>
      )}

      <section className="demo-repos" aria-label="Demo repositories">
        {buttons.map((d) => (
          <button key={d.id} type="button" className="demo-button" onClick={() => onDemo(d)}>
            {d.label}
          </button>
        ))}
      </section>
    </main>
  );
}
