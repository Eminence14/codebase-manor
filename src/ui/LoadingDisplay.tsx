import { useEffect, useState } from "react";

export const LOADING_STAGES = [
  "Reading the repository",
  "Finding the hauntings",
  "Building the manor",
] as const;

const FLAME_GOLD = "#f2c46b";
const MOSS = "#8fa173";

/** True while the `prefers-reduced-motion: reduce` media query matches. */
export function useReducedMotion(): boolean {
  const query = "(prefers-reduced-motion: reduce)";
  const read = () =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia(query).matches
      : false;
  const [reduced, setReduced] = useState(read);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia(query);
    const onChange = () => setReduced(mql.matches);
    onChange();
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

export interface LoadingDisplayProps {
  /** Index into LOADING_STAGES of the stage in progress. */
  stageIndex: number;
  onCancel: () => void;
  /** Override for tests; defaults to the media query. */
  reducedMotion?: boolean;
}

export function LoadingDisplay({ stageIndex, onCancel, reducedMotion }: LoadingDisplayProps) {
  const queried = useReducedMotion();
  const reduced = reducedMotion ?? queried;
  const current = Math.min(Math.max(stageIndex, 0), LOADING_STAGES.length - 1);

  return (
    <section className="loading-display paper-card" aria-label="Loading">
      {/* Animated spinner only when motion is allowed (Requirement 13.5). */}
      {!reduced && <div className="loading-spinner" aria-hidden="true" />}
      <ol className="loading-stages">
        {LOADING_STAGES.map((name, i) => {
          const state = i < current ? "done" : i === current ? "current" : "pending";
          const style =
            state === "current"
              ? { color: FLAME_GOLD }
              : state === "done"
                ? { color: MOSS }
                : undefined;
          return (
            <li
              key={name}
              className={`loading-stage loading-stage-${state}`}
              data-state={state}
              style={style}
              {...(state === "current" ? { role: "status", "aria-current": "step" as const } : {})}
            >
              {state === "done" ? "✓ " : ""}
              {name}
            </li>
          );
        })}
      </ol>
      <button type="button" className="cancel-button" onClick={onCancel}>
        Cancel
      </button>
    </section>
  );
}
