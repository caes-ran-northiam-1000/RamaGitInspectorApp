# GitHub integration through the local CLI

Rama Git Inspector does **not** register or require a Rama-owned GitHub App, OAuth application, client ID or client secret.

GitHub integration is delegated to the GitHub CLI (`gh`) and the user's existing local Git authentication configuration. This keeps authentication under the user's control and avoids embedding an application identity or maintaining a second credential store.

## Install and authenticate

On macOS:

```sh
brew install gh
gh auth login
gh auth setup-git
gh auth status
```

Choose the GitHub host and authentication method in the interactive CLI. The CLI manages its credentials using its configured secure storage. Do not paste tokens into Rama, repository files, Git remote URLs or command-line flags.

## How Rama uses authentication

- **Git transport:** `git fetch`, `pull`, `push`, `clone`, remote tag operations, Git LFS and migration are executed by the local Git executable. SSH keys, ssh-agent and the configured Git credential helper determine access.
- **GitHub collaboration:** repository metadata, issues, pull requests and repository creation use the local `gh` executable and its authenticated API client.
- **Permissions:** GitHub enforces the authenticated user's access. Rama displays the repository permission reported by GitHub CLI when available, and Git remains the authority for remote push/fetch success.
- **Account lifecycle:** use `gh auth login`, `gh auth switch`, `gh auth logout` and `gh auth status` in Terminal. Rama refreshes the detected state; it does not silently sign out, switch accounts or store a parallel token.

## Troubleshooting

Check local authentication:

```sh
gh auth status
git remote -v
git config --show-origin --get-regexp 'credential|url\..*\.insteadof'
ssh-add -l
```

Run `gh auth setup-git` after choosing the account you want Git to use. For SSH remotes, ensure the relevant key is loaded in ssh-agent and registered with the remote host. For HTTPS remotes, configure Git Credential Manager or the credential helper recommended for your platform.

An authenticated GitHub CLI account does not automatically grant repository access. Organization policy, SSO authorization and repository permissions remain enforced by GitHub.
