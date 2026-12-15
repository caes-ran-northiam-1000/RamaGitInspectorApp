import { test, expect, openDemoRepo, mockCalls, setMockState } from "./fixtures";

test("a paused rebase shows progress and keeps Continue blocked while conflicts remain", async ({ app }) => {
  await setMockState(app, { operation: { kind: "rebase", current: 1, total: 2, conflicts: 1, can_skip: true } });
  await openDemoRepo(app);

  await expect(app.getByRole("status").getByRole("heading", { name: /A rebase is in progress \(commit 1 of 2\)/ })).toBeVisible();
  await expect(app.getByRole("button", { name: "Continue", exact: true })).toBeDisabled();
  await expect(app.getByRole("button", { name: "Skip commit" })).toBeDisabled();

  await app.getByRole("status").getByRole("button", { name: "Resolve conflicts…" }).click();
  await expect(app.getByRole("dialog").getByRole("heading", { name: "Conflict assistant" })).toBeVisible();
  expect(await mockCalls(app, "operation_continue")).toEqual([]);
});

test("a paused merge with all conflicts resolved can continue", async ({ app }) => {
  await setMockState(app, { operation: { kind: "merge", current: null, total: null, conflicts: 0, can_skip: false } });
  await openDemoRepo(app);
  await expect(app.getByRole("button", { name: "Continue", exact: true })).toBeEnabled();
  await app.getByRole("button", { name: "Continue", exact: true }).click();
  await expect.poll(() => mockCalls(app, "operation_continue")).toHaveLength(1);
});

test("aborting a paused operation asks first", async ({ app }) => {
  await setMockState(app, { operation: { kind: "merge", current: null, total: null, conflicts: 0, can_skip: false } });
  await openDemoRepo(app);
  await app.getByRole("button", { name: "Abort", exact: true }).click();
  await expect(app.getByRole("dialog").getByRole("heading", { name: "Abort a merge?" })).toBeVisible();
  expect(await mockCalls(app, "abort_in_progress")).toEqual([]);
  await app.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
});
