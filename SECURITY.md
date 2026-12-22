# Security Policy

## Reporting a vulnerability

Please do not report exploitable security issues in public issues or pull requests. Contact the repository maintainers privately through the GitHub repository's Security Advisories feature.

Include the affected version or commit, macOS version and architecture, a concise reproduction, impact and any proposed mitigation. Do not include real credentials or private repository data in a report.

## Security boundaries

- Repository commands operate only on repositories explicitly opened during the app session.
- Git operations use argument arrays through the Rust `GitRunner`; commands are not assembled into shell scripts.
- GitHub OAuth tokens are held in the operating-system keychain and are not returned to React or written to remote URLs or the operation journal.
- GitHub collaboration uses HTTPS API requests and the signed-in user's permissions.
- Destructive branch, tag, stash and rewrite operations create recovery refs or patches where the operation supports them.
- The local repository-health scanner is intentionally bounded and heuristic. It skips symbolic links, caps file count and bytes, and reports paths/categories without returning matched secret values. It is not a complete secret scanner, malware scanner, dependency audit or Git-history scanner.
- CI runs npm and Cargo dependency advisory audits. These reports do not establish that application code or dependencies are vulnerability-free.

## Credential response

Treat any credential found by the local scan as exposed until proven otherwise. Revoke or rotate it first, then remove it from the current tree and Git history. Deleting it in a later commit does not remove it from earlier commits.
