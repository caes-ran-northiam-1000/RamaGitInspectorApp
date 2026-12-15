import { beforeEach, describe, expect, it } from "vitest";
import { usePreferencesStore } from "../../stores/preferencesStore";

describe("preferences store", () => {
  beforeEach(() => {
    window.localStorage.clear();
    usePreferencesStore.setState({ theme: "system", density: "comfortable" });
  });

  it("persists density and theme", () => {
    usePreferencesStore.getState().setDensity("compact");
    usePreferencesStore.getState().setTheme("dark");
    const saved = JSON.parse(window.localStorage.getItem("rama.preferences.v1") ?? "{}");
    expect(saved.density).toBe("compact");
    expect(saved.theme).toBe("dark");
  });

  it("ignores a corrupt stored value rather than failing", () => {
    window.localStorage.setItem("rama.preferences.v1", "{not json");
    expect(() => usePreferencesStore.getState()).not.toThrow();
  });
});
