import { useState, useMemo, useEffect } from "react";
import { useSelectionStore } from "../../stores/selectionStore";
import { useBranches, useStatus, useStashes } from "../../hooks/useRepository";
import { useDialogStore } from "../../stores/dialogStore";
import { type PaletteCommand, buildCommands, matchesQuery } from "./CommandRegistry";

interface SuggestedAction {
  id: string;
  label: string;
  reason: string;
  run: () => void;
  shortcut?: string;
}

const RECENT_COMMANDS_KEY = "rama.recent-commands.v1";
const MAX_RECENT = 5;

export function useEnhancedCommands(handlers: any) {
  const repo = useSelectionStore((state) => state.repoPath);
  const branches = useBranches(repo);
  const status = useStatus(repo);
  const stashes = useStashes(repo);
  const close = useDialogStore((state) => state.close);

  const [recentCommands, setRecentCommands] = useState<string[]>([]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(RECENT_COMMANDS_KEY);
      if (saved) {
        setRecentCommands(JSON.parse(saved));
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const addToRecent = (commandId: string) => {
    setRecentCommands((prev) => {
      const filtered = prev.filter((id) => id !== commandId);
      const updated = [commandId, ...filtered].slice(0, MAX_RECENT);
      try {
        localStorage.setItem(RECENT_COMMANDS_KEY, JSON.stringify(updated));
      } catch {
        // Ignore storage errors
      }
      return updated;
    });
  };

  const contextualSuggestions = useMemo<SuggestedAction[]>(() => {
    if (!repo) return [];

    const suggestions: SuggestedAction[] = [];
    const isDirty = (status.data?.unstaged?.length ?? 0) > 0 || (status.data?.staged?.length ?? 0) > 0;
    const currentBranch = branches.data?.find((b) => b.is_current);
    const stashCount = stashes.data?.length ?? 0;

    if (isDirty) {
      suggestions.push({
        id: "suggest-stash",
        label: "Stash changes",
        reason: "You have uncommitted changes",
        run: () => { handlers.journal?.(); },
      });
      suggestions.push({
        id: "suggest-commit",
        label: "Commit changes",
        reason: "You have uncommitted changes",
        run: () => { close(); },
      });
    }

    if (currentBranch?.ahead > 0) {
      suggestions.push({
        id: "suggest-push",
        label: "Push current branch",
        reason: `You have ${currentBranch.ahead} unpushed commit${currentBranch.ahead > 1 ? "s" : ""}`,
        run: () => handlers.push?.(),
        shortcut: "⌘P",
      });
    }

    if (currentBranch?.behind > 0) {
      suggestions.push({
        id: "suggest-pull",
        label: "Pull changes",
        reason: `You are ${currentBranch.behind} commit${currentBranch.behind > 1 ? "s" : ""} behind`,
        run: () => handlers.pull?.(),
      });
    }

    if (stashCount > 0) {
      suggestions.push({
        id: "suggest-stash-apply",
        label: "Apply stash",
        reason: `You have ${stashCount} saved stash${stashCount > 1 ? "es" : ""}`,
        run: () => { handlers.manageMode?.(); },
      });
    }

    if (status.data?.conflicted?.length > 0) {
      suggestions.push({
        id: "suggest-resolve",
        label: "Resolve conflicts",
        reason: `You have ${status.data.conflicted.length} conflicted file${status.data.conflicted.length > 1 ? "s" : ""}`,
        run: () => { close(); },
      });
    }

    return suggestions.slice(0, 3);
  }, [repo, status.data, branches.data, stashes.data, handlers, close]);

  const baseCommands = useMemo(() => buildCommands(handlers), [handlers]);

  const runCommand = (command: PaletteCommand | SuggestedAction) => {
    const id = "id" in command ? command.id : command.id;
    command.run();
    addToRecent(id);
  };

  const filteredCommands = useMemo(() => {
    const recent = recentCommands
      .map((id) => baseCommands.find((c) => c.id === id))
      .filter((c): c is PaletteCommand => c !== undefined);

    return {
      suggestions: contextualSuggestions,
      recent,
      all: baseCommands,
    };
  }, [contextualSuggestions, recentCommands, baseCommands]);

  return { filteredCommands, runCommand, addToRecent };
}

export function highlightMatch(text: string, query: string): JSX.Element {
  if (!query) return <>{text}</>;

  const lowerText = text.toLowerCase();
  const lowerQuery = query.toLowerCase();
  const indices: number[] = [];

  let queryIndex = 0;
  for (let i = 0; i < text.length && queryIndex < lowerQuery.length; i++) {
    if (text[i].toLowerCase() === lowerQuery[queryIndex]) {
      indices.push(i);
      queryIndex++;
    }
  }

  if (indices.length === 0) return <>{text}</>;

  const parts: JSX.Element[] = [];
  let lastIndex = 0;

  for (const index of indices) {
    if (index > lastIndex) {
      parts.push(<span key={`text-${index}`}>{text.slice(lastIndex, index)}</span>);
    }
    parts.push(<mark key={`mark-${index}`}>{text[index]}</mark>);
    lastIndex = index + 1;
  }

  if (lastIndex < text.length) {
    parts.push(<span key="text-end">{text.slice(lastIndex)}</span>);
  }

  return <>{parts}</>;
}
