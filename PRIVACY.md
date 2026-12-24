# Privacy

Rama Git Inspector App stores repository paths, recent-repository lists and a local operation journal on your Mac. It sends no analytics or telemetry.

GitHub collaboration uses the locally installed GitHub CLI (`gh`) and the user's own authenticated CLI session. Rama does not register an OAuth application, create a client ID, collect a GitHub token, or keep a parallel token store. Git remote operations run through the local Git executable and use the user's configured SSH agent or Git credential helper. GitHub access is governed by the account and permissions configured in those local tools.

Rama contacts GitHub or other remote Git hosts only when a user invokes a GitHub collaboration or Git remote operation. Public project templates may be fetched on request during repository setup.

The repository health scan runs locally. It checks bounded working-tree and index data and returns finding categories and paths; detected secret values are never included in reports or sent to a server.
