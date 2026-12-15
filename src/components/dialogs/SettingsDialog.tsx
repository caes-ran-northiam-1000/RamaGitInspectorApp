import { useDialogStore } from "../../stores/dialogStore";
import { usePreferencesStore, type DensityChoice, type ThemeChoice } from "../../stores/preferencesStore";
import { BottomPanel } from "../common/BottomPanel";
import { t } from "../../i18n";

/** Settings dialog for theme and density preferences. */
export function SettingsDialog() {
  const close = useDialogStore((s) => s.close);
  const theme = usePreferencesStore((s) => s.theme);
  const density = usePreferencesStore((s) => s.density);
  const setTheme = usePreferencesStore((s) => s.setTheme);
  const setDensity = usePreferencesStore((s) => s.setDensity);

  return (
    <BottomPanel title={t("settings.title")} onClose={close}>
      <div style={{ display: "grid", gap: 16 }}>
        <section aria-label={t("theme.label")}>
          <h3 className="section-title">{t("theme.label")}</h3>
          <div style={{ display: "grid", gap: 8 }}>
            <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <input
                type="radio"
                name="theme"
                value="system"
                checked={theme === "system"}
                onChange={() => setTheme("system" as ThemeChoice)}
              />
              <span>{t("theme.system")}</span>
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <input
                type="radio"
                name="theme"
                value="light"
                checked={theme === "light"}
                onChange={() => setTheme("light" as ThemeChoice)}
              />
              <span>{t("theme.light")}</span>
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <input
                type="radio"
                name="theme"
                value="dark"
                checked={theme === "dark"}
                onChange={() => setTheme("dark" as ThemeChoice)}
              />
              <span>{t("theme.dark")}</span>
            </label>
          </div>
        </section>

        <section aria-label={t("density.label")}>
          <h3 className="section-title">{t("density.label")}</h3>
          <div style={{ display: "grid", gap: 8 }}>
            <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <input
                type="radio"
                name="density"
                value="comfortable"
                checked={density === "comfortable"}
                onChange={() => setDensity("comfortable" as DensityChoice)}
              />
              <span>{t("density.comfortable")}</span>
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <input
                type="radio"
                name="density"
                value="compact"
                checked={density === "compact"}
                onChange={() => setDensity("compact" as DensityChoice)}
              />
              <span>{t("density.compact")}</span>
            </label>
          </div>
        </section>
      </div>
    </BottomPanel>
  );
}
