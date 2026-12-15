import { usePreferencesStore, type DensityChoice, type ThemeChoice } from "../../stores/preferencesStore";
import { t } from "../../i18n";

/** Theme and density pickers for the context bar. Native selects keep them keyboard and VoiceOver friendly. */
export function PreferenceControls() {
  const theme = usePreferencesStore((s) => s.theme);
  const density = usePreferencesStore((s) => s.density);
  const setTheme = usePreferencesStore((s) => s.setTheme);
  const setDensity = usePreferencesStore((s) => s.setDensity);

  return (
    <div className="pref-controls">
      <label className="visually-hidden-label">
        <span className="sr-only">{t("theme.label")}</span>
        <select value={theme} onChange={(e) => setTheme(e.target.value as ThemeChoice)} title={t("theme.label")}>
          <option value="system">{t("theme.system")}</option>
          <option value="light">{t("theme.light")}</option>
          <option value="dark">{t("theme.dark")}</option>
        </select>
      </label>
      <label>
        <span className="sr-only">{t("density.label")}</span>
        <select value={density} onChange={(e) => setDensity(e.target.value as DensityChoice)} title={t("density.label")}>
          <option value="comfortable">{t("density.comfortable")}</option>
          <option value="compact">{t("density.compact")}</option>
        </select>
      </label>
    </div>
  );
}
