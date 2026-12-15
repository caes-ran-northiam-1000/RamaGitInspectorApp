import { useEffect, type ReactNode } from "react";
import { usePreferencesStore } from "../../stores/preferencesStore";

/**
 * Applies the chosen theme and density as data attributes on <html>. The theme
 * "system" removes the attribute so the media query decides.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const theme = usePreferencesStore((s) => s.theme);
  const density = usePreferencesStore((s) => s.density);
  useEffect(() => {
    const root = document.documentElement;
    if (theme === "system") delete root.dataset.theme;
    else root.dataset.theme = theme;
  }, [theme]);
  useEffect(() => {
    document.documentElement.dataset.density = density;
  }, [density]);
  return <>{children}</>;
}
