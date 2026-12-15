import { test, expect, openDemoRepo, mockCalls } from "./fixtures";

test("discarding a file asks first, and only runs after confirmation", async ({ app }) => {
  await openDemoRepo(app);
  await app.getByRole("button", { name: "src/app.ts" }).click();
  await app.getByRole("button", { name: "Discard", exact: true }).click();

  const dialog = app.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: /Discard changes to src\/app.ts/ })).toBeVisible();
  expect(await mockCalls(app, "discard_file")).toEqual([]);

  await dialog.getByRole("button", { name: "Discard changes" }).click();
  await expect.poll(() => mockCalls(app, "discard_file")).toEqual([{ repo: "/mock/demo", path: "src/app.ts" }]);
});

test("cancelling the discard changes nothing", async ({ app }) => {
  await openDemoRepo(app);
  await app.getByRole("button", { name: "src/app.ts" }).click();
  await app.getByRole("button", { name: "Discard", exact: true }).click();
  await app.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(app.getByRole("dialog")).toHaveCount(0);
  expect(await mockCalls(app, "discard_file")).toEqual([]);
});
