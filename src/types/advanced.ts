// Mirrors rama_core::conflicts, rebase, submodules, lfs, version and task models.
export interface ConflictSides { path: string; base: string | null; ours: string | null; theirs: string | null; has_markers: boolean; is_binary: boolean; working: string | null; }
export type TodoAction = "pick" | "squash" | "fixup" | "drop";
export interface TodoStep { sha: string; subject: string; action: TodoAction; }
export interface SubmoduleEntry { path: string; sha: string; state: "clean" | "moved" | "conflict" | "uninitialized"; describe: string | null; }
export interface LfsStatus { installed: boolean; version: string | null; patterns: string[]; tracked_files: number | null; }
export interface GitCheck { installed: boolean; version: string | null; supported: boolean; minimum: string; message: string; }
export interface BisectStatus { active: boolean; current_commit: string | null; log: string; bad_commit_anchor: string | null; }
export interface TaskSubtask { id: string; title: string; completed: boolean; created_at: number; }
export interface TaskAttachment { id: string; name: string; size_bytes: number; relative_path: string; created_at: number; }
export interface WorktreeTask {
  id: string; title: string; description: string | null; priority: "low" | "normal" | "high" | "urgent"; subtasks: TaskSubtask[]; attachments: TaskAttachment[];
  branch: string; worktree_path: string; issue_url: string | null; status: "active" | "review" | "done";
  created_at: number; updated_at: number;
}
