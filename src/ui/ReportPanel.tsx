import { useEffect, useState } from "react";
import type { ManorPlan, ReportEntry, Severity } from "../core/types";

export interface ReportPanelProps {
  plan: ManorPlan;
  /** Called with the Placement id of the entry's first Subject_Id. */
  onFocusPlacement?: (placementId: string) => void;
  /** Collapsed state is owned by the HUD. Ignored in full-page mode. Default true. */
  open?: boolean;
  /** "panel" floats over the scene; "fullpage" is the WebGL fallback. */
  mode?: "panel" | "fullpage";
}

const SEVERITY_WORD: Record<Severity, string> = {
  problem: "Problem",
  "in-progress": "In progress",
  done: "Done",
  info: "Info",
};

const NARROW_QUERY = "(max-width: 699px)";

function useNarrowViewport(): boolean {
  const get = () =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia(NARROW_QUERY).matches
      : false;
  const [narrow, setNarrow] = useState(get);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia(NARROW_QUERY);
    const update = () => setNarrow(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, []);
  return narrow;
}

function findPlacementId(plan: ManorPlan, entry: ReportEntry): string | null {
  const first = entry.subjectIds[0];
  if (first === undefined) return null;
  return plan.placements.find((p) => p.subjectId === first)?.id ?? null;
}

export function ReportPanel({
  plan,
  onFocusPlacement,
  open = true,
  mode = "panel",
}: ReportPanelProps) {
  const narrow = useNarrowViewport();
  const fullPage = mode === "fullpage";
  const entries = plan.hauntingModel.report;

  if (!fullPage && !open) return null;

  const className = [
    "report-panel",
    "paper-card",
    fullPage ? "report-panel--fullpage" : narrow ? "report-panel--sheet" : "report-panel--side",
  ].join(" ");

  return (
    <section className={className} aria-label="Haunting report" role="region">
      <h2 className="report-panel__title">Haunting report</h2>
      {fullPage && (
        <p className="report-panel__notice" role="status">
          The 3D view is unavailable in this browser. Here is the full report.
        </p>
      )}
      {entries.length === 0 ? (
        <p className="report-panel__empty">Nothing is haunted here.</p>
      ) : (
        <ul className="report-panel__list">
          {entries.map((entry) => {
            const placementId = fullPage ? null : findPlacementId(plan, entry);
            const word = SEVERITY_WORD[entry.severity];
            const marked = entry.severity !== "info" && entry.signalColour !== null;
            const body = (
              <>
                <span className="report-entry__severity">
                  {marked && (
                    <span
                      className={`report-entry__marker report-entry__marker--${entry.severity}`}
                      style={{ backgroundColor: entry.signalColour ?? undefined }}
                      aria-hidden="true"
                    />
                  )}
                  <span className="report-entry__severity-word">{word}</span>
                </span>
                <span className="report-entry__text">{entry.text}</span>
              </>
            );
            return (
              <li
                key={entry.id}
                className={`report-entry report-entry--${entry.severity}`}
              >
                {placementId !== null && onFocusPlacement ? (
                  // A native button gives Tab, Enter and Space activation.
                  <button
                    type="button"
                    className="report-entry__button"
                    onClick={() => onFocusPlacement(placementId)}
                  >
                    {body}
                  </button>
                ) : (
                  <div className="report-entry__body">{body}</div>
                )}
                <a
                  className="report-entry__link"
                  href={entry.linkTarget}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open on GitHub
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export default ReportPanel;
