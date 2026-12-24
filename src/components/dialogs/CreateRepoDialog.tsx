import { useState, useEffect } from "react";
import { useSelectionStore } from "../../stores/selectionStore";
import { useDialogStore } from "../../stores/dialogStore";
import { useCommand } from "../../hooks/useCommand";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Modal } from "../common/Modal";
import { EmptyState } from "../common/EmptyState";
import * as gh from "../../services/git-api/github";

interface GitIgnoreTemplate {
  name: string;
  key: string;
}

const COMMON_GITIGNORE_TEMPLATES: GitIgnoreTemplate[] = [
  { name: "None", key: "" },
  { name: "Node", key: "Node" },
  { name: "Python", key: "Python" },
  { name: "Go", key: "Go" },
  { name: "Rust", key: "Rust" },
  { name: "Java", key: "Java" },
  { name: "Ruby", key: "Ruby" },
  { name: "Rust", key: "Rust" },
  { name: "TypeScript", key: "TypeScript" },
  { name: "C++", key: "C++" },
  { name: "C#", key: "Csharp" },
  { name: "Vue", key: "Vue" },
  { name: "React", key: "React" },
  { name: "Angular", key: "Angular" },
  { name: "Svelte", key: "Svelte" },
  { name: "Next.js", key: "Nextjs" },
  { name: "Nuxt", key: "Nuxt" },
  { name: "Laravel", key: "Laravel" },
  { name: "Django", key: "Django" },
  { name: "Rails", key: "Rails" },
  { name: "Spring", key: "Spring" },
  { name: "ASP.NET", key: "AspNet" },
  { name: "Flutter", key: "Flutter" },
  { name: "Dart", key: "Dart" },
  { name: "Swift", key: "Swift" },
  { name: "Kotlin", key: "Kotlin" },
  { name: "PHP", key: "PHP" },
  { name: "Perl", key: "Perl" },
  { name: "Haskell", key: "Haskell" },
  { name: "Elixir", key: "Elixir" },
  { name: "Scala", key: "Scala" },
  { name: "Clojure", key: "Clojure" },
  { name: "R", key: "R" },
  { name: "Julia", key: "Julia" },
  { name: "MATLAB", key: "Matlab" },
  { name: "Unity", key: "Unity" },
  { name: "Unreal Engine", key: "UnrealEngine" },
];

export function CreateRepoDialog() {
  const repo = useSelectionStore((state) => state.repoPath);
  const close = useDialogStore((state) => state.close);
  const run = useCommand();
  const queryClient = useQueryClient();

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [isPrivate, setIsPrivate] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ url: string } | null>(null);

  // New options
  const [selectedGitIgnore, setSelectedGitIgnore] = useState("");
  const [createReadme, setCreateReadme] = useState(true);
  const [autoInitGit, setAutoInitGit] = useState(false);
  const [addRemote, setAddRemote] = useState(true);
  const [autoPush, setAutoPush] = useState(false);
  const [isGitRepo, setIsGitRepo] = useState(false);

  const accounts = useQuery({
    queryKey: ["github", "accounts"],
    queryFn: async () => {
      const info = await gh.githubAccount();
      if (!info) return [];
      const owners = await gh.githubOwners();
      return owners.owners;
    },
    enabled: true,
  });

  const [selectedOwner, setSelectedOwner] = useState("");

  useEffect(() => {
    if (accounts.data && accounts.data.length > 0 && !selectedOwner) {
      setSelectedOwner(accounts.data[0].login);
    }
  }, [accounts.data, selectedOwner]);

  // Check if current directory is a git repository
  useEffect(() => {
    const checkGitRepo = async () => {
      if (!repo) return;
      try {
        await run(() => gh.checkGitRepo(repo));
        setIsGitRepo(true);
      } catch {
        setIsGitRepo(false);
      }
    };
    void checkGitRepo();
  }, [repo, run]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!repo || !name.trim()) return;

    setIsCreating(true);
    setError(null);

    try {
      // Step 1: Initialize git if needed
      if (autoInitGit && !isGitRepo) {
        await run(() => gh.initGitRepo(repo));
      }

      // Step 2: Create the GitHub repository
      const ownerInfo = accounts.data?.find((o) => o.login === selectedOwner);
      const createResult = await run(() => gh.githubCreateRepository(
        selectedOwner,
        ownerInfo?.kind === "organization" || false,
        name.trim(),
        isPrivate,
        description.trim() || null,
      ));
      if (!createResult) {
        throw new Error("GitHub repository creation was not confirmed. Check the local GitHub CLI session and try again.");
      }

      // Step 3: Create .gitignore if selected
      if (selectedGitIgnore) {
        await run(() => gh.createGitIgnore(repo, selectedGitIgnore));
      }

      // Step 4: Create README if selected
      if (createReadme) {
        await run(() => gh.createReadme(repo, name.trim(), description.trim()));
      }

      // Step 5: Add remote if selected
      if (addRemote) {
        const remoteUrl = createResult.clone_url;
        await run(() => gh.addRemote(repo, "origin", remoteUrl));
      }

      // Step 6: Stage and commit if there are changes
      if (selectedGitIgnore || createReadme) {
        await run(() => gh.stageAll(repo));
        await run(() => gh.commit(repo, `Initial commit`));
      }

      // Step 7: Push if selected
      if (autoPush && addRemote) {
        await run(() => gh.push(repo, "origin", "main"));
      }

      setResult({ url: createResult.html_url });
      void queryClient.invalidateQueries({ queryKey: ["github", "workspace"] });
    } catch (e: any) {
      setError(e?.message || "Failed to create repository");
    } finally {
      setIsCreating(false);
    }
  };

  const handleClose = () => {
    close();
    // Reset state after animation
    setTimeout(() => {
      setName("");
      setDescription("");
      setIsPrivate(false);
      setSelectedGitIgnore("");
      setCreateReadme(true);
      setAutoInitGit(false);
      setAddRemote(true);
      setAutoPush(false);
      setError(null);
      setResult(null);
    }, 300);
  };

  if (!repo) return null;

  return (
    <Modal onClose={handleClose} title="Create GitHub Repository">
      {result ? (
        <div className="dialog-content">
          <div className="success-message">
            <h3>Repository Created Successfully!</h3>
            <p className="muted">Your repository has been created on GitHub.</p>
          </div>

          <div className="dialog-section">
            <label className="form-field">
              <span>Repository URL</span>
              <input value={result.url} readOnly />
            </label>
          </div>

          <div className="dialog-actions">
            <button
              onClick={() => window.open(result.url, "_blank")}
              className="primary"
            >
              Open on GitHub
            </button>
            <button onClick={handleClose}>Close</button>
          </div>
        </div>
      ) : (
        <form className="dialog-content" onSubmit={handleSubmit}>
          {accounts.isLoading && <p className="muted">Loading GitHub accounts...</p>}
          {accounts.error && (
            <EmptyState>Failed to load GitHub accounts. Please sign in first.</EmptyState>
          )}

          {accounts.data && (
            <>
              <div className="dialog-section">
                <label className="form-field">
                  <span>Owner</span>
                  <select
                    value={selectedOwner}
                    onChange={(e) => setSelectedOwner(e.target.value)}
                  >
                    {accounts.data.map((owner) => (
                      <option key={owner.login} value={owner.login}>
                        {owner.login} ({owner.kind === "organization" ? "Organization" : "User"})
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="dialog-section">
                <label className="form-field">
                  <span>Repository name</span>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="my-awesome-repo"
                    required
                  />
                </label>
                <label className="form-field">
                  <span>Description (optional)</span>
                  <textarea
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    rows={3}
                    placeholder="A brief description of your repository"
                  />
                </label>
              </div>

              <div className="dialog-section">
                <label className="check-field">
                  <input
                    type="checkbox"
                    checked={isPrivate}
                    onChange={(e) => setIsPrivate(e.target.checked)}
                  />
                  <span>Private repository</span>
                </label>
              </div>

              <div className="dialog-section">
                <label className="form-field">
                  <span>.gitignore template</span>
                  <select
                    value={selectedGitIgnore}
                    onChange={(e) => setSelectedGitIgnore(e.target.value)}
                  >
                    {COMMON_GITIGNORE_TEMPLATES.map((template) => (
                      <option key={template.key} value={template.key}>
                        {template.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="dialog-section">
                <label className="check-field">
                  <input
                    type="checkbox"
                    checked={createReadme}
                    onChange={(e) => setCreateReadme(e.target.checked)}
                  />
                  <span>Create README.md</span>
                </label>
              </div>

              {!isGitRepo && (
                <div className="dialog-section">
                  <label className="check-field">
                    <input
                      type="checkbox"
                      checked={autoInitGit}
                      onChange={(e) => setAutoInitGit(e.target.checked)}
                    />
                    <span>Initialize Git repository</span>
                  </label>
                  <p className="muted small">This directory is not a Git repository. Check this to initialize it.</p>
                </div>
              )}

              <div className="dialog-section">
                <label className="check-field">
                  <input
                    type="checkbox"
                    checked={addRemote}
                    onChange={(e) => setAddRemote(e.target.checked)}
                  />
                  <span>Add GitHub remote</span>
                </label>
              </div>

              {addRemote && (
                <div className="dialog-section">
                  <label className="check-field">
                    <input
                      type="checkbox"
                      checked={autoPush}
                      onChange={(e) => setAutoPush(e.target.checked)}
                    />
                    <span>Push to GitHub after creation</span>
                  </label>
                  <p className="muted small">Only available if Git is initialized and remote is added.</p>
                </div>
              )}

              {error && (
                <div className="dialog-error" role="alert">
                  {error}
                </div>
              )}

              <div className="dialog-actions">
                <button type="button" onClick={handleClose}>Cancel</button>
                <button
                  type="submit"
                  className="primary"
                  disabled={!name.trim() || isCreating}
                >
                  {isCreating ? "Creating..." : "Create Repository"}
                </button>
              </div>
            </>
          )}
        </form>
      )}
    </Modal>
  );
}
