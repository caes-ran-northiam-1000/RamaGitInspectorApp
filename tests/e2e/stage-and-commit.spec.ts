import { test, expect, openDemoRepo, mockCalls } from "./fixtures";

test("staging a file and committing it", async ({ app }) => {
  await openDemoRepo(app);
  await app.getByRole("button", { name: "src/app.ts" }).click();
  await expect(app.getByRole("region", { name: "Diff for src/app.ts" })).toBeVisible();

  await app.getByRole("button", { name: "Stage", exact: true }).click();
  await expect(app.getByRole("heading", { name: "Staged (1)" })).toBeVisible();

  await app.getByRole("textbox", { name: "Commit message" }).fill("Rename count to total");
  await app.getByRole("button", { name: "Commit", exact: true }).click();

  await expect.poll(() => mockCalls(app, "create_commit")).toEqual([
    { repo: "/mock/demo", message: "Rename count to total", amend: false },
  ]);
});

test("the hunk diff highlights the changed word", async ({ app }) => {
  await openDemoRepo(app);
  await app.getByRole("button", { name: "src/app.ts" }).click();
  const diff = app.getByRole("region", { name: "Diff for src/app.ts" });
  await expect(diff.locator("mark.word-changed").first()).toBeVisible();
});

test("stashes the selected hunk from the Working diff", async ({ app }) => {
  await openDemoRepo(app);
  await app.getByRole("button", { name: "src/app.ts" }).click();

  const diff = app.getByRole("region", { name: "Diff for src/app.ts" });
  await expect(diff.getByRole("checkbox", { name: "Select hunk 1" })).toBeVisible();
  await diff.getByRole("checkbox", { name: "Select hunk 1" }).check();
  await diff.getByRole("button", { name: /Stash selected hunks \(1\)/ }).click();

  await expect.poll(() => mockCalls(app, "stash_hunks")).toEqual([
    { repo: "/mock/demo", path: "src/app.ts", hunkIndices: [0], message: null },
  ]);
});
