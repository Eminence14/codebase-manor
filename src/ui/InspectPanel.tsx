import { useCallback, useEffect, useRef } from "react";
import type { ReactNode } from "react";
import type {
  Alcove,
  Candle,
  FileObject,
  ManorPlan,
  Placement,
  ReportEntry,
  Room,
} from "../core/types";

export interface InspectPanelProps {
  plan: ManorPlan;
  /** Id of the clicked Placement, or null when the panel is closed. */
  placementId: string | null;
  onClose: () => void;
}

interface Content {
  title: string;
  /** What the object is. */
  what: ReactNode;
  /** Why it is haunted (or that it is not). */
  why: ReactNode;
  details: ReactNode[];
  linkTarget: string | null;
}

/** Plain-unit size, e.g. "12.3 KB". */
export function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "unknown size";
  if (bytes < 1024) return `${bytes} ${bytes === 1 ? "byte" : "bytes"}`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[i]}`;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function findReport(plan: ManorPlan, id: string | null): ReportEntry | null {
  if (id === null) return null;
  return plan.hauntingModel.report.find((e) => e.id === id) ?? null;
}

function findReportBySubject(
  plan: ManorPlan,
  subjectId: string | null,
): ReportEntry | null {
  if (subjectId === null) return null;
  return (
    plan.hauntingModel.report.find((e) => e.subjectIds.includes(subjectId)) ??
    null
  );
}

function litWing(plan: ManorPlan) {
  const wing = plan.hauntingModel.specWing;
  return wing.kind === "lit" ? wing : null;
}

function findCandle(
  plan: ManorPlan,
  subjectId: string | null,
): { candle: Candle; alcove: Alcove } | null {
  const wing = litWing(plan);
  if (!wing || subjectId === null) return null;
  for (const alcove of wing.alcoves) {
    const candle = alcove.candles.find((c) => c.subjectId === subjectId);
    if (candle) return { candle, alcove };
  }
  return null;
}

const TIER_WORDS: Record<Room["tier"], string> = {
  fresh: "Changed within the last 30 days",
  quiet: "Untouched for 30+ days",
  stale: "Untouched for 180+ days",
  ancient: "Untouched for 365+ days, or no known change date",
};

function roomContent(
  plan: ManorPlan,
  placement: Placement,
  isHall: boolean,
): Content | null {
  const room = plan.hauntingModel.rooms.find(
    (r) => r.subjectId === placement.subjectId,
  );
  const report =
    findReport(plan, placement.reportEntryId) ??
    findReportBySubject(plan, placement.subjectId);
  const label = room ? room.label : isHall ? "Grand Hall" : "Room";
  const details: ReactNode[] = [];
  if (room) {
    details.push(
      `${plural(room.fileCount, "file", "files")}, ${formatSize(room.totalSize)} in total`,
    );
    details.push(TIER_WORDS[room.tier]);
    if (room.hiddenFileCount > 0) {
      details.push(
        `${plural(room.hiddenFileCount, "file is", "files are")} not shown to keep the room readable`,
      );
    }
  }
  return {
    title: label,
    what: isHall
      ? "The Grand Hall holds the files at the top level of the repo."
      : `A room for the ${label} folder.`,
    why: report
      ? report.text
      : "This room changed within the last 30 days, so nothing is reported.",
    details,
    linkTarget: report ? report.linkTarget : null,
  };
}

function buildContent(plan: ManorPlan, placement: Placement): Content | null {
  const model = plan.hauntingModel;
  switch (placement.kind) {
    case "file": {
      const file = placement as FileObject;
      const report = findReport(plan, file.reportEntryId);
      return {
        title: file.path,
        what: `A file, shown as a ${file.fileKind}.`,
        why: report ? report.text : "No haunting is reported for this file.",
        details: [`Path: ${file.path}`, `Size: ${formatSize(file.size)}`],
        linkTarget: file.linkTarget,
      };
    }
    case "ghost": {
      const ghost = model.ghosts.find((g) => g.subjectId === placement.subjectId);
      if (!ghost) return null;
      const report =
        findReport(plan, placement.reportEntryId) ??
        findReportBySubject(plan, ghost.subjectId);
      return {
        title: "Ghost",
        what: "A ghost haunts a file that still has unfinished notes in it.",
        why: report
          ? report.text
          : `${plural(ghost.markerCount, "marker", "markers")} left in this file.`,
        details: [
          `File: ${ghost.path}`,
          `Markers: ${ghost.kinds.join(" and ")}, ${plural(ghost.markerCount, "marker", "markers")} in total`,
          `First marker (line ${ghost.firstMarkerLine}): ${ghost.firstMarkerText}`,
        ],
        linkTarget: report ? report.linkTarget : null,
      };
    }
    case "candle": {
      const found = findCandle(plan, placement.subjectId);
      if (!found) return null;
      const report =
        findReport(plan, placement.reportEntryId) ??
        findReportBySubject(plan, found.candle.subjectId);
      const done = found.candle.state === "lit";
      return {
        title: "Candle",
        what: "A candle stands for one task in a spec.",
        why: done
          ? "This task is done, so its candle is lit."
          : "This task is still open.",
        details: [
          `Task: ${found.candle.taskText}`,
          `Status: ${done ? "Done" : "Open"}`,
          `Spec: ${found.alcove.specName}`,
        ],
        linkTarget: report ? report.linkTarget : null,
      };
    }
    case "portrait": {
      const wing = litWing(plan);
      const portrait = wing?.portraits.find(
        (p) => p.subjectId === placement.subjectId,
      );
      if (!portrait) return null;
      const report =
        findReport(plan, placement.reportEntryId) ??
        findReportBySubject(plan, portrait.subjectId);
      const extra = portrait.ruleCount - portrait.rules.length;
      return {
        title: portrait.title,
        what: `A portrait of the steering file ${portrait.fileName}.`,
        why: report
          ? report.text
          : "Steering files tell Kiro how to work in this repo.",
        details: [
          ...portrait.rules.map((r) => `Rule: ${r}`),
          ...(extra > 0 ? [`+${extra} more rules`] : []),
        ],
        linkTarget: report ? report.linkTarget : null,
      };
    }
    case "clock": {
      const wing = litWing(plan);
      const clock = wing?.clocks.find((c) => c.subjectId === placement.subjectId);
      if (!clock) return null;
      const report =
        findReport(plan, placement.reportEntryId) ??
        findReportBySubject(plan, clock.subjectId);
      return {
        title: "Clock",
        what: "A clock stands for a Kiro hook.",
        why: "Hooks fire by themselves when their trigger happens.",
        details: [`Hook: ${clock.hookName}`],
        linkTarget: report ? report.linkTarget : null,
      };
    }
    case "alcove": {
      const wing = litWing(plan);
      const alcove = wing?.alcoves.find((a) => a.subjectId === placement.subjectId);
      if (!alcove) return null;
      const report =
        findReport(plan, placement.reportEntryId) ??
        findReportBySubject(plan, alcove.subjectId);
      const details = [
        `${alcove.done} of ${plural(alcove.total, "task", "tasks")} done, ${alcove.open} open`,
      ];
      if (alcove.hiddenTaskCount > 0) {
        details.push(
          `${plural(alcove.hiddenTaskCount, "task is", "tasks are")} not shown as candles`,
        );
      }
      return {
        title: alcove.specName,
        what: `An alcove for the spec ${alcove.specName}.`,
        why: report ? report.text : "Each candle in this alcove is one task.",
        details,
        linkTarget: report ? report.linkTarget : null,
      };
    }
    case "boarded-wing": {
      const report =
        findReport(plan, placement.reportEntryId) ??
        findReportBySubject(plan, placement.subjectId);
      return {
        title: "Boarded-up wing",
        what: "The spec wing is boarded up because this repo has no Kiro specs.",
        why: report
          ? report.text
          : "No specs, steering files or hooks were found.",
        details: [],
        linkTarget: report ? report.linkTarget : null,
      };
    }
    case "room":
      return roomContent(plan, placement, false);
    case "hall":
      return roomContent(plan, placement, true);
    default:
      return null;
  }
}

export function InspectPanel({ plan, placementId, onClose }: InspectPanelProps) {
  const placement =
    placementId === null
      ? null
      : (plan.placements.find((p) => p.id === placementId) ?? null);
  const content = placement ? buildContent(plan, placement) : null;
  const open = content !== null;

  const closeRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  // Remember the opener when the panel opens, move focus into it, and give
  // focus back when it closes.
  useEffect(() => {
    if (!open) return;
    const active = document.activeElement;
    openerRef.current = active instanceof HTMLElement ? active : null;
    closeRef.current?.focus();
    return () => {
      const opener = openerRef.current;
      openerRef.current = null;
      if (opener && opener.isConnected) opener.focus();
    };
  }, [open]);

  const close = useCallback(() => onClose(), [onClose]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, close]);

  if (!content) return null;

  return (
    <aside
      className="inspect-panel"
      role="dialog"
      aria-modal="false"
      aria-labelledby="inspect-panel-title"
    >
      <button
        ref={closeRef}
        type="button"
        className="inspect-panel__close"
        aria-label="Close"
        onClick={close}
      >
        ×
      </button>
      <h2 id="inspect-panel-title" className="inspect-panel__title">
        {content.title}
      </h2>
      <p className="inspect-panel__what">{content.what}</p>
      <p className="inspect-panel__why">{content.why}</p>
      {content.details.length > 0 && (
        <ul className="inspect-panel__details">
          {content.details.map((d, i) => (
            <li key={i}>{d}</li>
          ))}
        </ul>
      )}
      {content.linkTarget && (
        <a
          className="inspect-panel__link"
          href={content.linkTarget}
          target="_blank"
          rel="noopener noreferrer"
        >
          Open on GitHub
        </a>
      )}
    </aside>
  );
}

export default InspectPanel;
