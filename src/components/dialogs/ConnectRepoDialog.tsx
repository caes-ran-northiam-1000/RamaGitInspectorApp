import { useState } from "react";
import { useSelectionStore } from "../../stores/selectionStore";
import { useDialogStore } from "../../stores/dialogStore";
import { useCommand } from "../../hooks/useCommand";
import { useQueryClient } from "@tanstack/react-query";
import { Modal } from "../common/Modal";
import { EmptyState } from "../common/EmptyState";
import * as gh from "../../services/git-api/github";

export function ConnectRepoDialog() {
  const repo = useSelectionStore((state) => state.repoPath);
  const close = useDialogStore((state) => state.close);
  const run = useCommand();
  const queryClient = useQueryClient();

  const [repoUrl, setRepoUrl] = useState("");
  const [remoteName, setRemoteName] = useState("origin");
  const [remoteType, setRemoteType] = useState<"https" | "ssh">("https");
  const [setUpstream, setSetUpstream] = useState(true);
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const [parsedInfo, setParsedInfo] = useState<{ owner: string; repo: string } | null>(null);

  const handleUrlChange = (url: string) => {
    setRepoUrl(url);
    setError(null);

    // Simple client-side URL parsing
    try {
      if (url.trim()) {
        // Try to parse GitHub URL patterns
        const patterns = [
          /https?:\/\/github\.com\/([^\/]+)\/([^\/\.]+)/i,
          /git@github\.com:([^\/]+)\/([^\/\.]+)/i,
        ];

        for (const pattern of patterns) {
          const match = url.match(pattern);
          if (match) {
            setParsedInfo({ owner: match[1], repo: match[2] });
            return;
          }
        }
        setParsedInfo(null);
      } else {
        setParsedInfo(null);
      }
    } catch {
      setParsedInfo(null);
    }
  };

  const handleConnect = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!repo || !repoUrl.trim()) return;

    setIsConnecting(true);
    setError(null);

    try {
      // Step 1: Add the remote
      await run(() => gh.addRemote(repo, remoteName, repoUrl));

      // Step 2: Set up upstream tracking if requested
      if (setUpstream) {
        const currentBranch = await run(() => gh.getCurrentBranch(repo));
        if (currentBranch) {
          await run(() => gh.setUpstream(repo, remoteName, currentBranch));
        }
      }

      setSuccess(true);
      void queryClient.invalidateQueries({ queryKey: ["github", "workspace"] });
    } catch (e: any) {
      setError(e?.message || "Failed to connect repository");
    } finally {
      setIsConnecting(false);
    }
  };

  const handleClose = () => {
    close();
    // Reset state after animation
    setTimeout(() => {
      setRepoUrl("");
      setRemoteName("origin");
      setRemoteType("https");
      setSetUpstream(true);
      setError(null);
      setSuccess(false);
      setParsedInfo(null);
    }, 300);
  };

  if (!repo) return null;

  return (
    <Modal onClose={handleClose} title="Connect to GitHub Repository">
      {success ? (
        <div className="dialog-content">
          <div className="success-message">
            <h3>Repository Connected Successfully!</h3>
            <p className="muted">Your local repository is now connected to GitHub.</p>
          </div>

          {parsedInfo && (
            <div className="dialog-section">
              <label className="form-field">
                <span>Connected to</span>
                <input value={`${parsedInfo.owner}/${parsedInfo.repo}`} readOnly />
              </label>
            </div>
          )}

          <div className="dialog-actions">
            <button onClick={handleClose}>Close</button>
          </div>
        </div>
      ) : (
        <form className="dialog-content" onSubmit={handleConnect}>
          <div className="dialog-section">
            <label className="form-field">
              <span>GitHub repository URL</span>
              <input
                value={repoUrl}
                onChange={(e) => handleUrlChange(e.target.value)}
                placeholder="https://github.com/owner/repo.git"
                required
              />
              <p className="muted small">
                Enter the full clone URL from GitHub (HTTPS or SSH)
              </p>
            </label>
          </div>

          {parsedInfo && (
            <div className="dialog-section">
              <div className="info-box">
                <p><strong>Detected:</strong> {parsedInfo.owner}/{parsedInfo.repo}</p>
              </div>
            </div>
          )}

          <div className="dialog-section">
            <label className="form-field">
              <span>Remote name</span>
              <input
                value={remoteName}
                onChange={(e) => setRemoteName(e.target.value)}
                placeholder="origin"
              />
            </label>
          </div>

          <div className="dialog-section">
            <label className="check-field">
              <input
                type="checkbox"
                checked={setUpstream}
                onChange={(e) => setSetUpstream(e.target.checked)}
              />
              <span>Set up upstream tracking</span>
            </label>
            <p className="muted small">
              Configure the current branch to track the remote branch. This enables pull/push without specifying the remote.
            </p>
          </div>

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
              disabled={!repoUrl.trim() || isConnecting}
            >
              {isConnecting ? "Connecting..." : "Connect Repository"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
