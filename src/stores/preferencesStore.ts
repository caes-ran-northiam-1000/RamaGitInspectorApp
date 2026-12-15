import { create } from "zustand";

export type ThemeChoice = "system" | "light" | "dark";
export type DensityChoice = "comfortable" | "compact";

const KEY = "rama.preferences.v1";

interface Preferences {
  theme: ThemeChoice;
  density: DensityChoice;
  backupRetentionDays: number;
}

const DEFAULTS: Preferences = { theme: "system", density: "comfortable", backupRetentionDays: 30 };

const THEMES: ThemeChoice[] = ["system", "light", "dark"];
const DENSITIES: DensityChoice[] = ["comfortable", "compact"];

/** Reads preferences. Storage can be unavailable (private windows, blocked storage), so failures fall back to defaults. */
function load(): Preferences {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    const parsed = JSON.parse(raw) as Partial<Preferences>;
    return {
      theme: THEMES.includes(parsed.theme as ThemeChoice) ? (parsed.theme as ThemeChoice) : DEFAULTS.theme,
      density: DENSITIES.includes(parsed.density as DensityChoice) ? (parsed.density as DensityChoice) : DEFAULTS.density,
      backupRetentionDays:
        typeof parsed.backupRetentionDays === "number" ? parsed.backupRetentionDays : DEFAULTS.backupRetentionDays,
    };
  } catch {
    return DEFAULTS;
  }
}

function save(prefs: Preferences) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // Preferences simply will not persist; the app keeps working.
  }
}

interface PreferencesState extends Preferences {
  setTheme: (theme: ThemeChoice) => void;
  setDensity: (density: DensityChoice) => void;
  setBackupRetentionDays: (days: number) => void;
}

function snapshot(state: Preferences): Preferences {
  return { theme: state.theme, density: state.density, backupRetentionDays: state.backupRetentionDays };
}

export const usePreferencesStore = create<PreferencesState>((set, get) => ({
  ...load(),
  setTheme: (theme) => {
    set({ theme });
    save({ ...snapshot(get()), theme });
  },
  setDensity: (density) => {
    set({ density });
    save({ ...snapshot(get()), density });
  },
  setBackupRetentionDays: (backupRetentionDays) => {
    const days = Math.min(365, Math.max(1, Math.round(backupRetentionDays)));
    set({ backupRetentionDays: days });
    save({ ...snapshot(get()), backupRetentionDays: days });
  },
}));
