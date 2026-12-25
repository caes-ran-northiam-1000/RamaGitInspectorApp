import { test, expect, openDemoRepo, mockCalls, setMockState } from "./fixtures";

test("repository quality audit presents local policy findings", async ({ app }) => {
  await openDemoRepo(app);
  await app.getByRole("navigation", { name: "Workspace mode" }).getByRole("button", { name: "Inspect" }).click();
  await app.locator(".inspect-panel-nav").getByRole("button", { name: "Quality Audit" }).click();

  await expect(app.getByRole("heading", { name: "Repository Quality Audit" })).toBeVisible();
  await expect(app.getByText("87/100", { exact: true })).toBeVisible();
  await expect(app.getByText("Workflow grants broad write permissions")).toBeVisible();
  expect(await mockCalls(app, "repository_quality")).toHaveLength(1);
});

test("regression bisect starts and records a candidate result", async ({ app }) => {
  await setMockState(app, {
    commits: [
      { sha: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", short_sha: "bbbbbbb", parents: ["aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"], author_name: "Dev", author_email: "dev@example.com", author_unix: 1700000002, refs: ["main"], signature: "N", subject: "Known bad revision" },
      { sha: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", short_sha: "aaaaaaa", parents: ["0000000000000000000000000000000000000000"], author_name: "Dev", author_email: "dev@example.com", author_unix: 1700000001, refs: [], signature: "N", subject: "Known good revision" },
      { sha: "0000000000000000000000000000000000000000", short_sha: "0000000", parents: [], author_name: "Dev", author_email: "dev@example.com", author_unix: 1700000000, refs: [], signature: "N", subject: "Initial commit" },
    ],
  });
  await openDemoRepo(app);
  await app.getByRole("button", { name: "History", exact: true }).click();
  await app.locator('nav[aria-label="History workspace"]').getByRole("button", { name: "Regression Bisect" }).click();

  await app.getByLabel("Known bad commit").selectOption("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb");
  await app.getByLabel("Known good commit").selectOption("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
  await app.getByRole("button", { name: "Start bisect" }).click();

  await expect(app.getByText("Investigation active", { exact: true })).toBeVisible();
  expect(await mockCalls(app, "bisect_start")).toMatchObject([{
    repo: "/mock/demo",
    bad: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    good: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  }]);
  await app.getByRole("button", { name: "Mark good" }).click();
  expect(await mockCalls(app, "bisect_mark")).toMatchObject([{
    repo: "/mock/demo",
    result: "good",
  }]);
});

test("worktree task orchestrator creates, updates and removes a task workspace", async ({ app }) => {
  await openDemoRepo(app);
  await app.getByRole("navigation", { name: "Workspace mode" }).getByRole("button", { name: "Manage" }).click();
  await app.locator(".management-panel-nav").getByRole("button", { name: "Tasks" }).click();

  await app.getByLabel("Task title").fill("Implement review dashboard");
  await app.getByLabel("Description / acceptance notes").fill("Add a review workspace with tests and documented acceptance criteria.");
  await app.locator(".worktree-task-manager form select").first().selectOption("high");
  await app.locator(".worktree-task-manager").getByLabel("New branch").fill("feature/review-dashboard");
  await app.getByLabel("Worktree destination (absolute path)").fill("/mock/review-dashboard");
  await app.getByLabel("Related GitHub issue (optional)").fill("https://github.com/octo/demo/issues/7");
  await app.getByRole("button", { name: "Create task and worktree" }).click();

  await expect(app.getByText("Implement review dashboard", { exact: true })).toBeVisible();
  await expect(app.getByText("Board", { exact: true })).toBeVisible();
  await app.getByLabel("Find a task").fill("review dashboard");
  await expect(app.getByText("Implement review dashboard", { exact: true })).toBeVisible();
  await app.getByRole("button", { name: "List", exact: true }).click();
  await app.getByText("Edit acceptance notes", { exact: true }).click();
  await app.locator(".task-description-editor textarea").fill("Updated notes from the task board.");
  await app.getByRole("button", { name: "Save notes" }).click();
  expect(await mockCalls(app, "worktree_task_update_details")).toContainEqual(expect.objectContaining({
    id: expect.any(String),
    description: "Updated notes from the task board.",
    priority: "high",
  }));
  expect(await mockCalls(app, "worktree_task_create")).toMatchObject([{
    repo: "/mock/demo",
    title: "Implement review dashboard",
    branch: "feature/review-dashboard",
    worktreePath: "/mock/review-dashboard",
    issueUrl: "https://github.com/octo/demo/issues/7",
    description: "Add a review workspace with tests and documented acceptance criteria.",
    priority: "high",
  }]);

  const taskCard = app.locator(".worktree-task-item").filter({ hasText: "Implement review dashboard" });
  await taskCard.locator(".task-issue-link-editor summary").click();
  await taskCard.getByLabel("GitHub issue URL for Implement review dashboard").fill("https://github.com/octo/demo/issues/9");
  await taskCard.getByRole("button", { name: "Save issue link" }).click();
  expect(await mockCalls(app, "worktree_task_set_issue_url")).toMatchObject([{
    repo: "/mock/demo",
    id: expect.any(String),
    issueUrl: "https://github.com/octo/demo/issues/9",
  }]);
  await taskCard.getByRole("button", { name: "Post task update" }).click();
  await expect(app.getByRole("status").getByText("Task update posted to GitHub issue #9.")).toBeVisible();
  expect(await mockCalls(app, "github_post_issue_comment")).toMatchObject([{
    owner: "octo",
    repo: "demo",
    issueNumber: 9,
    body: expect.stringContaining("Rama task update"),
  }]);

  await taskCard.getByRole("button", { name: "Add attachment" }).click();
  await expect(taskCard.getByText("design.png", { exact: true })).toBeVisible();
  expect(await mockCalls(app, "worktree_task_add_attachment")).toMatchObject([{
    repo: "/mock/demo",
    id: expect.any(String),
    sourcePath: "/mock/source/design.png",
  }]);
  await taskCard.locator(".task-attachment-actions").getByRole("button", { name: "Open" }).click();
  expect(await mockCalls(app, "worktree_task_attachment_path")).toMatchObject([{
    repo: "/mock/demo",
    id: expect.any(String),
    attachmentId: expect.any(String),
  }]);
  await taskCard.locator(".task-attachment-actions").getByRole("button", { name: "Remove" }).click();
  const attachmentDialog = app.getByRole("dialog");
  await attachmentDialog.getByRole("button", { name: "Remove attachment" }).click();
  expect(await mockCalls(app, "worktree_task_remove_attachment")).toHaveLength(1);

  await app.getByLabel("Status for Implement review dashboard").selectOption("review");
  expect(await mockCalls(app, "worktree_task_set_status")).toMatchObject([{
    repo: "/mock/demo",
    status: "review",
  }]);

  await app.getByRole("button", { name: "Remove", exact: true }).click();
  const dialog = app.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: /Remove task/ })).toBeVisible();
  await dialog.getByRole("button", { name: "Remove worktree" }).click();
  expect(await mockCalls(app, "worktree_task_remove")).toHaveLength(1);
});

test("three-way conflict assistant exposes the base version", async ({ app }) => {
  await setMockState(app, {
    operation: { kind: "merge", current: null, total: null, conflicts: 1, can_skip: false },
  });
  await openDemoRepo(app);
  await app.getByRole("status").getByRole("button", { name: "Resolve conflicts…" }).click();

  const dialog = app.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Conflict assistant" })).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "Base" })).toBeVisible();
  await dialog.getByRole("button", { name: "Take base" }).click();
  expect(await mockCalls(app, "conflict_take_side")).toMatchObject([{
    repo: "/mock/demo",
    path: "src/app.ts",
    side: "base",
  }]);
});
