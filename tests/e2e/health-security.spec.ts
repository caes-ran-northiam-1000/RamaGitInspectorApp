import { test, expect, openDemoRepo } from "./fixtures";

test("repository health workspace renders the local inspection report", async ({ app }) => {
  await openDemoRepo(app);
  await app.getByRole("navigation", { name: "Repository" }).getByRole("button", { name: "Insights", exact: true }).click();
  await app.locator(".inspect-panel-nav").getByRole("button", { name: "Health & Security" }).click();

  await expect(app.getByRole("heading", { name: "Repository Health & Security" })).toBeVisible();
  await expect(app.getByText("Current branch")).toBeVisible();
  await expect(app.getByText("No findings from the checks performed.")).toBeVisible();
  const calls = await app.evaluate(() => (
    window as unknown as { __RAMA_MOCK__: { calls: { cmd: string }[] } }
  ).__RAMA_MOCK__.calls.map((call) => call.cmd));
  expect(calls).toContain("repository_health");
});
