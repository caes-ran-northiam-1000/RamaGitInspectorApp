import { test, expect, mockCalls } from "./fixtures";

test("migration wizard reaches the plan without pushing anything", async ({ app }) => {
  await app.getByRole("button", { name: "Open repository…" }).click();
  await expect(app.getByText("src/app.ts")).toBeVisible();

  // The migration action is in the slide-in Inspector. Open it first; the
  // drawer's content is off-canvas until the user explicitly opens it.
  await app.getByRole("button", { name: "Toggle inspector" }).click();
  await app.locator(".inspector").getByRole("button", { name: "Migrate or connect to GitHub…" }).click();
  const wizard = app.getByRole("dialog", { name: "Connect or migrate to GitHub" });
  await expect(wizard.locator("strong", { hasText: "octo" })).toBeVisible();
  await wizard.getByRole("button", { name: "Continue" }).click();

  await wizard.getByRole("radio", { name: /octo/ }).check();
  await wizard.getByRole("button", { name: "Continue" }).click();

  await wizard.getByLabel("Repository name").fill("demo");
  await wizard.getByRole("button", { name: "Create empty repository" }).click();
  await expect(wizard.getByRole("button", { name: /Created octo\/demo/ })).toBeVisible();
  await wizard.getByRole("button", { name: "Continue" }).click();

  await wizard.getByRole("button", { name: "Review plan" }).click();
  await expect(wizard.getByText("https://github.com/octo/demo.git")).toBeVisible();
  await expect(wizard.getByRole("button", { name: "Push to GitHub" })).toBeEnabled();

  // Dry run: the plan is shown, and the push command is never sent.
  expect(await mockCalls(app, "github_migrate")).toEqual([]);
  expect((await mockCalls(app, "github_create_repository")).length).toBe(1);
});
