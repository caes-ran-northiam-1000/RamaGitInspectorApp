import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GitHubPanel } from "../../components/panels/GitHubPanel";
import { HealthPanel } from "../../components/panels/HealthPanel";
import { useSelectionStore } from "../../stores/selectionStore";

vi.mock("../../services/git-api/github", () => ({
  githubAccount: () => Promise.resolve(null),
  githubRepositories: () => Promise.resolve([]),
  githubIssues: () => Promise.resolve([]),
  githubPullRequests: () => Promise.resolve([]),
  githubCreateIssue: () => Promise.resolve(null),
  githubCreatePullRequest: () => Promise.resolve(null),
}));

vi.mock("../../services/git-api/health", () => ({
  repositoryHealth: () => Promise.resolve({
    branch: "main",
    commit_count: 3,
    local_branches: 1,
    remote_branches: 0,
    remote_count: 0,
    tag_count: 0,
    tracked_files: 4,
    staged_files: 0,
    unstaged_files: 0,
    untracked_files: 0,
    conflicted_files: 0,
    shallow: false,
    object_store_bytes: 2048,
    scan_incomplete: false,
    findings: [],
  }),
}));

function wrap(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{ui}</QueryClientProvider>;
}

async function violations(container: HTMLElement) {
  const result = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  return result.violations.map((violation) => `${violation.id}: ${violation.help}`);
}

afterEach(() => {
  useSelectionStore.setState({ repoPath: null, tabs: [], file: null, commit: null, historyPath: null });
});

describe("Wave D accessibility", () => {
  it("local GitHub CLI authentication landing page has no axe violations", async () => {
    const { container } = render(wrap(<GitHubPanel />));
    expect(await screen.findByRole("heading", { name: "GitHub Collaboration" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Authenticate locally in Terminal" })).toBeTruthy();
    expect(await violations(container)).toEqual([]);
  });

  it("repository health report has no axe violations", async () => {
    useSelectionStore.getState().setRepo("/tmp/rama-health-fixture", "fixture");
    const { container } = render(wrap(<HealthPanel />));
    expect(await screen.findByRole("heading", { name: "Repository Health & Security" })).toBeTruthy();
    expect(await violations(container)).toEqual([]);
  });
});
