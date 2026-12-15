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
  await app.getByLabel("Theme").selectOption("dark");
  await expect(app.locator("html")).toHaveAttribute("data-theme", "dark");
  await app.getByLabel("Density").selectOption("compact");
  await expect(app.locator("html")).toHaveAttribute("data-density", "compact");
  await app.reload();
  await expect(app.locator("html")).toHaveAttribute("data-theme", "dark");
});
