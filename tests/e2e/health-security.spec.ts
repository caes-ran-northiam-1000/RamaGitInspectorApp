import { test, expect, openDemoRepo } from "./fixtures";

test("repository health workspace renders the local inspection report", async ({ app }) => {
  await openDemoRepo(app);
  await app.getByRole("navigation", { name: "Workspace mode" }).getByRole("button", { name: "Inspect" }).click();
  await app.locator(".inspect-panel-nav").getByRole("button", { name: "Health & Security" }).click();

  await expect(app.getByRole("heading", { name: "Repository health and security" })).toBeVisible();
  await expect(app.getByText("Current branch")).toBeVisible();
  await expect(app.getByText("No findings from the checks performed.")).toBeVisible();
  const calls = await app.evaluate(() => (
    window as unknown as { __RAMA_MOCK__: { calls: { cmd: string }[] } }
  ).__RAMA_MOCK__.calls.map((call) => call.cmd));
  expect(calls).toContain("repository_health");
});
