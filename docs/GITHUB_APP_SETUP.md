# GitHub OAuth setup guide moved

The setup guide was previously stored at this path under a misleading filename. The current guide is [GitHub OAuth Device Flow setup](GITHUB_OAUTH_SETUP.md).

Rama Git Inspector uses a GitHub OAuth App with Device Flow for cloud collaboration. It does **not** use a GitHub App installation flow. Git clone, fetch, pull, push and related remote operations continue through the local Git executable and the machine's local SSH/credential-helper configuration, with Keychain-backed askpass available for GitHub HTTPS remotes.
