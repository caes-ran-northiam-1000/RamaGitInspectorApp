import { test as base, expect, type Page } from "@playwright/test";
import { installMockBackend } from "./mockBackend";

export const test = base.extend<{ app: Page }>({
  app: async ({ page }, use) => {
    await page.addInitScript(installMockBackend);
    await page.goto("/");
    await use(page);
  },
});

export { expect };

/** Opens the mock repository through the Welcome screen, the same path a user takes. */
export async function openDemoRepo(page: Page) {
  await page.getByRole("button", { name: "Open repository…" }).click();
  await page.getByRole("navigation", { name: "Workspace" }).getByRole("button", { name: "Changes", exact: true }).click();
  await expect(page.getByRole("button", { name: "src/app.ts" })).toBeVisible();
}

export async function mockCalls(page: Page, cmd: string) {
  return page.evaluate((c) => {
    const calls = (window as unknown as { __RAMA_MOCK__: { calls: { cmd: string; args: unknown }[] } }).__RAMA_MOCK__.calls;
    return calls.filter((x) => x.cmd === c).map((x) => x.args);
  }, cmd);
}

/** Sets scripted state before the page reads it (call before openDemoRepo). */
export async function setMockState(page: Page, patch: Record<string, unknown>) {
  await page.evaluate((p) => Object.assign((window as unknown as { __RAMA_MOCK__: object }).__RAMA_MOCK__, p), patch);
}
