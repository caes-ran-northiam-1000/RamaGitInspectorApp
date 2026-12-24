import { test, expect, openDemoRepo } from "./fixtures";

test("the shortcut sheet opens from the keyboard and lists commands", async ({ app }) => {
  await openDemoRepo(app);
  await app.keyboard.press("Control+/");
  const sheet = app.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(sheet.getByText("Open repository")).toBeVisible();
  await app.keyboard.press("Escape");
  await expect(app.getByRole("dialog")).toHaveCount(0);
});

test("theme and density can be changed and persist", async ({ app }) => {
  await app.getByRole("button", { name: "Settings" }).click();
  const settings = app.getByRole("dialog", { name: "Settings" });
  await settings.getByRole("radio", { name: "Dark" }).check();
  await expect(app.locator("html")).toHaveAttribute("data-theme", "dark");
  await settings.getByRole("radio", { name: "Compact" }).check();
  await expect(app.locator("html")).toHaveAttribute("data-density", "compact");
  await app.reload();
  await expect(app.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(app.locator("html")).toHaveAttribute("data-density", "compact");
});
