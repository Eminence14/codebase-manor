import { createContext, useContext, type ReactNode } from "react";
import { QUALITY, type QualitySettings } from "./quality";

const QualityContext = createContext<QualitySettings>(QUALITY.medium);

/** Supplies the active quality tier's settings to every scene component. */
export function QualityProvider({ settings, children }: { settings: QualitySettings; children: ReactNode }) {
  return <QualityContext.Provider value={settings}>{children}</QualityContext.Provider>;
}

/** The active quality tier's settings. */
export function useQuality(): QualitySettings {
  return useContext(QualityContext);
}
