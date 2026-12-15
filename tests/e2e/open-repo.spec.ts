import { test, expect, openDemoRepo } from "./fixtures";

test("opening a repository shows its changed files", async ({ app }) => {
  await expect(app.getByRole("button", { name: "Open repository…" })).toBeVisible();
  await openDemoRepo(app);
  await expect(app.getByRole("heading", { name: "Unstaged (1)" })).toBeVisible();
  await expect(app.locator(".context-bar").getByText("demo")).toBeVisible();
});
