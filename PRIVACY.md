# Privacy

Rama Git Inspector App stores repository paths, recent-repository lists and a local operation journal on your Mac. It sends no analytics or telemetry.

GitHub cloud collaboration uses the GitHub OAuth Device Flow. The Rust backend stores access and refresh tokens only in macOS Keychain. The React webview never receives the raw access token. OAuth exchanges and authenticated GitHub API requests run in Rust.

Disconnect removes the saved OAuth credentials from Keychain. Tokens are never written to browser storage, remote URLs, Git configuration, process arguments, application logs or the operation journal.

Git remote transport remains local. For GitHub HTTPS remotes, the local Git executable uses a short-lived askpass helper that retrieves the token from Keychain only when Git requests a credential. SSH remotes continue to use the user's SSH agent and keys. Other hosts continue to use the user's configured local Git credential helper or SSH configuration.

GitHub access is limited by the requested scopes and by GitHub's account, organization, SSO, repository and branch-protection permissions. The app cannot grant permissions the authenticated user does not already have.

The repository health scan runs locally. It checks bounded working-tree and index data and returns finding categories and paths; detected secret values are never included in reports or sent to a server.
