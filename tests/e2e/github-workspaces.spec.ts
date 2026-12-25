import { test, expect, mockCalls } from "./fixtures";

test("Pull Request Review Studio loads discussion and submits reviews safely", async ({ app }) => {
  await app.getByRole("button", { name: "GitHub", exact: true }).click();
  await expect(app.getByText("@octo", { exact: true })).toBeVisible();
  await app.getByRole("button", { name: "Review Studio", exact: true }).click();

  await expect(app.getByRole("heading", { name: "Pull Request Review Studio" })).toBeVisible();
  await expect(app.locator(".github-review-file summary").getByText("src/app.ts", { exact: true })).toBeVisible();
  await expect(app.getByText("Please add a small regression test.")).toBeVisible();
  await expect(app.getByText("Could we cover the zero value too?")).toBeVisible();
  await expect(app.getByText("Resolve this thread after verifying the regression test.")).toBeVisible();
  await expect(app.getByText("Unresolved", { exact: true })).toBeVisible();
  await app.getByRole("button", { name: "Resolve thread" }).click();
  await expect(app.getByRole("status").getByText("Review thread resolved.")).toBeVisible();
  expect(await mockCalls(app, "github_set_pr_review_thread_resolved")).toMatchObject([{
    threadId: "PRRT_kwDOExampleThread",
    resolved: true,
  }]);

  await app.getByLabel("Review decision").selectOption("APPROVE");
  await app.getByLabel("Summary").fill("Verified the change and its regression coverage.");
  await app.getByLabel("End line").fill("2");
  await app.getByLabel("Start line (optional)").fill("1");
  await app.getByLabel("Inline comment").fill("Please retain this test in future refactors.");
  await app.getByRole("button", { name: "Submit review" }).click();

  await expect(app.getByRole("status").getByText("Review approve submitted for #8.")).toBeVisible();
  const submissions = await mockCalls(app, "github_submit_pr_review");
  expect(submissions).toHaveLength(1);
  expect(submissions[0]).toMatchObject({
    owner: "octo",
    repo: "demo",
    prNumber: 8,
    event: "APPROVE",
    body: "Verified the change and its regression coverage.",
    comments: [{
      path: "src/app.ts",
      line: 2,
      side: "RIGHT",
      start_line: 1,
      start_side: "RIGHT",
      body: "Please retain this test in future refactors.",
    }],
  });

  await app.getByLabel("GitHub usernames").fill("reviewer, maintainer");
  await app.getByRole("button", { name: "Request review" }).click();
  await expect(app.getByRole("status").getByText("Reviewers requested.")).toBeVisible();
  expect(await mockCalls(app, "github_request_pr_reviewers")).toHaveLength(1);
});

test("GitHub Actions Control Center dispatches, inspects, reruns and cancels workflows", async ({ app }) => {
  await app.getByRole("button", { name: "GitHub", exact: true }).click();
  await expect(app.getByText("@octo", { exact: true })).toBeVisible();
  await app.getByRole("button", { name: "Actions Center", exact: true }).click();

  await expect(app.getByRole("heading", { name: "GitHub Actions Control Center" })).toBeVisible();
  await expect(app.getByLabel("Workflow")).toHaveValue("10");
  await expect(app.getByLabel("Branch / ref")).toHaveValue("main");
  await app.getByLabel("Branch / ref").fill("release/1.0");
  await app.getByLabel("Inputs (JSON object)").fill('{"version":"1.0"}');
  await app.getByRole("button", { name: "Run workflow" }).click();

  await expect(app.getByRole("status").getByText("Workflow dispatch requested.")).toBeVisible();
  expect(await mockCalls(app, "github_dispatch_workflow")).toMatchObject([{
    owner: "octo",
    repo: "demo",
    workflowId: "10",
    branch: "release/1.0",
    inputs: { version: "1.0" },
  }]);

  await expect(app.getByText("test-results", { exact: true })).toBeVisible();
  await app.getByRole("button", { name: "Save ZIP" }).click();
  expect(await mockCalls(app, "github_download_workflow_artifact")).toMatchObject([{
    owner: "octo",
    repo: "demo",
    artifactId: 101,
    destinationPath: "/mock/downloads/test-results.zip",
  }]);
  expect(await mockCalls(app, "github_inspect_workflow_artifact_archive")).toMatchObject([{
    archivePath: "/mock/downloads/test-results.zip",
  }]);
  await expect(app.getByText("results/summary.json", { exact: true })).toBeVisible();
  await expect(app.getByText("2 entries", { exact: true })).toBeVisible();

  const buildJob = app.locator(".github-action-job").filter({ hasText: "Build application" });
  await expect(buildJob.locator("summary")).toBeVisible();
  await buildJob.locator("summary").click();
  await expect(buildJob.locator(".github-action-step").filter({ hasText: "Run tests" })).toBeVisible();
  await app.locator(".github-action-run").filter({ hasText: "CI workflow" }).click();
  await app.getByRole("button", { name: "Rerun failed" }).click();
  expect(await mockCalls(app, "github_rerun_workflow")).toMatchObject([{
    owner: "octo", repo: "demo", runId: 1, failedOnly: true,
  }]);

  await app.locator(".github-action-run").filter({ hasText: "Release workflow" }).click();
  await app.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(await mockCalls(app, "github_cancel_workflow")).toMatchObject([{
    owner: "octo", repo: "demo", runId: 2,
  }]);
});
