import { test, expect } from "./fixtures";

test("OAuth-backed GitHub workspace lists cloud resources and manages pull requests", async ({ app }) => {
  // GitHub collaboration is available before the user opens a local repository.
  await app.getByRole("button", { name: "GitHub", exact: true }).click();

  await expect(app.getByText("@octo", { exact: true })).toBeVisible();
  await expect(app.getByRole("heading", { name: "Repositories" })).toBeVisible();
  await expect(app.getByRole("button", { name: /demo/ })).toBeVisible();

  await app.getByRole("button", { name: "Pull Requests" }).click();
  await expect(app.getByText("#8 Example pull request")).toBeVisible();

  await app.getByLabel("Pull request title").fill("A test pull request");
  await app.getByLabel("Pull request head branch").fill("feature/test");
  await app.getByLabel("Pull request base branch").fill("main");
  await app.getByRole("button", { name: "Create pull request" }).click();
  await expect(app.getByText("Created pull request #10.")).toBeVisible();

  await app.getByRole("button", { name: "Branches" }).click();
  await expect(app.getByText("main", { exact: true })).toBeVisible();

  await app.getByRole("button", { name: "Issues" }).click();
  await expect(app.getByText("#7 Example issue")).toBeVisible();
  await app.getByLabel("Issue title").fill("A test issue");
  await app.getByLabel("Issue description").fill("Created in the OAuth-backed GitHub workspace.");
  await app.getByRole("button", { name: "Create issue" }).click();
  await expect(app.getByText("Created issue #11.")).toBeVisible();

  await app.getByRole("button", { name: "Actions" }).click();
  await expect(app.locator(".github-action-run").getByText("CI workflow", { exact: true })).toBeVisible();

  // Exercise Keychain-backed session removal and the Device Flow reconnect UI.
  await app.getByRole("button", { name: "Disconnect" }).click();
  await expect(app.getByRole("heading", { name: "Connect GitHub Account" })).toBeVisible();
  await app.getByRole("button", { name: "Connect GitHub Account" }).click();
  await expect(app.getByText("ABCD-EFGH")).toBeVisible();
  await expect(app.getByText("@octo", { exact: true })).toBeVisible();
});
