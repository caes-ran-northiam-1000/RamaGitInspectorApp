# GitHub App setup for Rama Git Inspector

GitHub integration is optional. Local Git workflows do not require a GitHub account, App registration or network access.

## Configure the GitHub App

Create a GitHub App owned by the account or organization that will authorize Rama.

1. Enable **Device Flow** in the app's general settings.
2. Configure user permissions:
   - **Metadata:** read-only.
   - **Issues:** read and write.
   - **Pull requests:** read and write.
   - **Contents:** read and write only when using the existing repository migration/push workflow.
3. Enable access to the repositories the user should be able to manage. Organization policies may require an organization owner to approve the app.
4. Copy the App's **Client ID**. It is a public identifier, not a client secret.

Set `RAMA_GITHUB_CLIENT_ID` before launching the app:

```sh
export RAMA_GITHUB_CLIENT_ID="your-github-app-client-id"
npm run tauri dev
```

For GitHub Actions, configure the repository variable `RAMA_GITHUB_CLIENT_ID`. A missing variable disables device-flow sign-in but does not disable local Git or the rest of the build.

## Token handling

The user authorization token is stored in the operating-system keychain. The Tauri command layer reads it when making GitHub API requests; the token is never returned to React, written to the remote URL, or included in the operation journal.

## Permissions and errors

The collaboration workspace reads the user's repositories and their issues and pull requests, and can create issues and pull requests. GitHub may reject a request when:
- the App does not have the corresponding user permission;
- an organization has not approved the App;
- the signed-in user cannot access the selected repository;
- the requested head branch has not been pushed to GitHub.

Rama reports these as GitHub API permission or not-found errors. Push your branch before creating a pull request.
