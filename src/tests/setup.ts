import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

// The Tauri bridge does not exist in jsdom. Tests that need it mock the service modules directly.
afterEach(() => {
  cleanup();
});
