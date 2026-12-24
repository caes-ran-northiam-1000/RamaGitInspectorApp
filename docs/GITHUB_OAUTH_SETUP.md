# GitHub OAuth Device Flow setup

Rama Git Inspector uses a GitHub OAuth App with Device Flow. The OAuth Client ID is a public application identifier; a client secret is not needed or embedded for this public-client flow.

## OAuth App settings

In the GitHub OAuth App settings for the application whose Client ID is configured in the Rust GitHub service:

1. Enable Device Flow.
2. The desktop flow does not redirect to a local callback URL.
3. Rama requests these scopes when the user chooses Connect GitHub Account:
   - repo: repository access, including private repositories the signed-in user can already access.
   - read:user: read the user's profile.
   - workflow: access workflow-related capabilities as permitted by GitHub.
   - offline_access: request an expiring access token and refresh token so the app can renew the session without asking the user to reconnect. This does not grant access to additional repository data.
4. GitHub still enforces account, organization, SSO, repository and branch-protection policy. OAuth scopes do not grant rights the signed-in account does not possess. GitHub documents that expiring OAuth tokens are short-lived and can be renewed with rotating refresh tokens; the app stores both tokens in Keychain and never exposes them to the webview.

## Device Flow and token handling

The Rust backend starts Device Flow with GitHub, returns the one-time device code and user code to the UI, and polls GitHub at the interval supplied by GitHub. The user enters the displayed code at GitHub's device verification page.

The access token is stored only in the macOS Keychain:

- Service: com.rama.git-inspector
- Account: github_oauth_token

Rama requests offline_access so GitHub can issue an expiring access token and rotating refresh token. The refresh token is stored separately as github_oauth_refresh_token. The React frontend receives only the public user profile and temporary device-flow information. Tokens are not written to browser storage, the Git repository, Git config, command arguments or the operation journal.

Disconnect removes the saved access and refresh token credentials from Keychain.

## Cloud operations in the GitHub tab

After connecting, the GitHub tab uses authenticated GitHub REST API requests from Rust for repository listing and creation, pull requests, branch listing, issue listing and Actions workflow runs. The UI never calls GitHub's authenticated API directly from the webview.

## Local Git transport

Git remains the local Git executable. For GitHub HTTPS remotes only, Rama passes a per-process GIT_ASKPASS configuration that points back to the app executable. Git invokes that helper for username/password prompts; the helper reads the token directly from Keychain. The token is never placed in the remote URL, Git config, process arguments or journal.

SSH remotes continue using the user's local ssh-agent and keys. Non-GitHub hosts continue using the user's configured local Git credential helper or SSH configuration. OAuth credentials are not applied to other hosts.

## Troubleshooting

If Device Flow cannot begin or GitHub returns device_flow_disabled, enable Device Flow in the OAuth App settings and try again. If authorization completes but repository data cannot be loaded, review the account's repository access, organization OAuth restrictions and SSO authorization. For Git transport issues, inspect the repository remote URL and confirm the local Git installation is available.
