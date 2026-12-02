import type { AudioState } from "../audio/AudioController";

export interface HudProps {
  /** True while in the First_Person_View; the "Back to exterior" button shows only then. */
  inFirstPerson: boolean;
  orbitOnly: boolean;
  audioState: AudioState;
  reportOpen: boolean;
  onBackToExterior: () => void;
  onToggleOrbitOnly: () => void;
  onToggleSound: () => void;
  onToggleReport: () => void;
  onNewRepo: () => void;
}

/** The row of buttons over the Manor_Scene (Requirements 12.9, 12.12, 16.11, 18.4 to 18.6). */
export function Hud({
  inFirstPerson,
  orbitOnly,
  audioState,
  reportOpen,
  onBackToExterior,
  onToggleOrbitOnly,
  onToggleSound,
  onToggleReport,
  onNewRepo,
}: HudProps) {
  const unavailable = audioState === "unavailable";
  const soundOn = audioState === "on";
  const soundLabel = unavailable ? "Sound unavailable" : "Sound";

  return (
    <div className="hud" role="toolbar" aria-label="Manor controls">
      {inFirstPerson && (
        <button type="button" className="hud__button" onClick={onBackToExterior}>
          Back to exterior
        </button>
      )}
      <button
        type="button"
        className="hud__button"
        aria-pressed={orbitOnly}
        onClick={onToggleOrbitOnly}
      >
        Orbit only
      </button>
      <button
        type="button"
        className={`hud__button${unavailable ? " hud__button--unavailable" : ""}`}
        aria-pressed={soundOn}
        aria-label={soundLabel}
        aria-disabled={unavailable || undefined}
        disabled={unavailable}
        onClick={onToggleSound}
      >
        {unavailable ? "Sound unavailable" : soundOn ? "Sound on" : "Sound off"}
      </button>
      <button
        type="button"
        className="hud__button"
        aria-pressed={reportOpen}
        onClick={onToggleReport}
      >
        Report
      </button>
      <button type="button" className="hud__button" onClick={onNewRepo}>
        New repo
      </button>
    </div>
  );
}
