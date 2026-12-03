import type { AudioState } from "../audio/AudioController";
import type { QualityChoice, QualityTier } from "../scene/quality";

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
  /** The visitor's quality choice, and the tier "Auto" resolves to on this device. */
  quality?: QualityChoice;
  autoTier?: QualityTier;
  onQualityChange?: (choice: QualityChoice) => void;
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
  quality = "auto",
  autoTier = "medium",
  onQualityChange,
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
      {onQualityChange && (
        <label className="hud__quality">
          Quality
          <select value={quality} onChange={(e) => onQualityChange(e.target.value as QualityChoice)}>
            <option value="auto">{`Auto (${autoTier})`}</option>
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>
        </label>
      )}
      <button type="button" className="hud__button" onClick={onNewRepo}>
        New repo
      </button>
    </div>
  );
}
