import { test, expect, openDemoRepo } from "./fixtures";

test("GitHub collaboration lists work items and creates an issue", async ({ app }) => {
  await openDemoRepo(app);
  await app.getByRole("button", { name: "Inspect" }).click();
  await app.getByRole("button", { name: "GitHub" }).click();

  await expect(app.getByRole("heading", { name: "GitHub collaboration" })).toBeVisible();
  await expect(app.getByLabel("Repository")).toHaveValue("octo/demo");
  await expect(app.getByText("#7 · Example issue")).toBeVisible();

  await app.getByLabel("New issue title").fill("A test issue");
  await app.getByLabel("Description").fill("Created from the GitHub workspace.");
  await app.getByRole("button", { name: "Create issue" }).click();
  await expect(app.getByText("Created issue #9.")).toBeVisible();

  await app.getByRole("button", { name: "Pull requests" }).click();
  await expect(app.getByText("#8 · Example pull request")).toBeVisible();
  await app.getByLabel("Pull request title").fill("A test pull request");
  await app.getByLabel("Head branch").fill("feature/test");
  await app.getByLabel("Base branch").fill("main");
  await app.getByRole("button", { name: "Create pull request" }).click();
  await expect(app.getByText("Created pull request #10.")).toBeVisible();
});
