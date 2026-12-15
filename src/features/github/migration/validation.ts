/** Mirrors rama_core::github::repos::validate_repo_name. Returns an explanation, or null when valid. */
export function validateName(name: string): string | null {
  if (!name) return "Enter a repository name.";
  if (name !== name.trim()) return "Remove spaces around the name.";
  if (name.length > 100) return "Names must be 100 characters or fewer.";
  if (name === "." || name === ".." || name.toLowerCase().endsWith(".git")) return "That name is reserved.";
  if (!/^[A-Za-z0-9._-]+$/.test(name)) return "Use only letters, numbers, '.', '-' and '_'.";
  return null;
}
